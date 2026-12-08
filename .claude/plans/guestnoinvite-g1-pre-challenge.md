---
pre_challenge: true
method: challenge-loop
branch: guestnoinvite-g1
diff_hash: d1def30b1d20bc188a95fb49d8cfb7dbfdcb5184fd0bba8dd1eadcbe7f41969c
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T16:45:51Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

G1 (Splinter 12-08 item 2, from the guest walk): a board that only joined a project from outside, or a project shared
only with the account's own computers, is no longer offered "Invite someone outside". The "+" opens the agent picker
directly and drops its menu semantics; an open menu closes when the refusing members answer lands; fedInviteOpen
refuses on such a project from any caller; openProject re-syncs the "+" once PJ_CURRENT is the new project.

Validation: yarn test:pre-pr PASSED (552 test files, 4516 pass, 0 fail, both browser-check gates with per-check
trailers); the 16 test files reaching openProject/fedMembersLoad/fedInviteOpen pass from the worktree (594 pass);
web.guest-no-outside-invite.test.js 11/11 with seven mutants each red.

### Iteration 1 (sonnet, blind)
- [WARNING] FIXED: the "+" kept aria-haspopup="menu" though it now opens a dialog; pjAddMenuSync's menu-state flag folds in the
  refusal, and fedMembersLoad runs the sync when its answer lands.
- [WARNING] FIXED: a menu open when the refusing answer arrived kept its outside item; the sync closes it.
- [NIT] no change: no wrong-project use found.
- [NIT] FIXED: comments ("Gap G1" now reads closed; a guest adding agents named as not this change's question).
- [NIT] FIXED: the ok:false arm carries a refusal-shaped body.

### Iteration 2 (opus, blind)
- [WARNING] FIXED: fedInviteOpen had no guard (the step-up return could reopen the sheet); it refuses now.
- [NIT] FIXED: pjAddMenuSync's caller list.
- [NIT] FIXED: the source-regex arm became behavioural (stubbed fetch, real fedMembersLoad). It exposed a stub that
  read the body as "consolidated", whose rail repaint ran the sync anyway; the stub is now the tab layout.
- [NIT] FIXED then MOVED in iteration 3: re-sync on entering a project.

### Iteration 3 (sonnet, blind)
- [WARNING] FIXED: the re-sync sat in fedMembersReset, which openProject calls before it sets PJ_CURRENT; moved to
  right after PJ_CURRENT = id, and the test follows openProject's order.
- [WARNING] DECIDED: closing an asking step opened before the answer dropped what was typed with no word; it is left
  open and its Make is refused with the owner-only sentence (reverts iteration 2's close; test + control).
- [NIT] GONE with the above (no stray "making the code" line).
- [NIT] FIXED: the new calls drop the typeof guard (function declarations hoist).

### Iteration 4 (opus, blind)
- No BLOCKER, WARNING or CONVENTION: converged. Every openProject caller runs after load (no TDZ); all three
  fedInviteOpen callers are covered.
- [NIT] KEPT: openProject's call is pinned by a source match; the order itself is tested behaviourally.
- [NIT] DEFERRED: a saved step-up return replayed on a refused project is dropped silently; rare, the server refuses a
  guest before any step-up.
- [NIT] DECLINED: no live-region line when a refusing answer closes an open menu; the next press works.
- [NIT] pre-existing on main: PJ_CURRENT = null paths do not sync a "+" that is off screen.

## Ledger totals
BLOCKER 0 · WARNING 6 (5 fixed, 1 decided) · NIT 12
