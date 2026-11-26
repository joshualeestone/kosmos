# clear-node-test-context-9120 — release.sh step 1e inherits NODE_TEST_CONTEXT

Card: kosmos#9120 (claimed:subzero).

## The bug (verified live on origin/main before building)

`tools/release.sh:997` (step 1e) runs:

```
node --test "$REPO/browser-checks-quarantine-guard.test.js"
```

When release.sh is itself spawned from inside `node --test` — which happens because
`tools.release-gate.test.js`'s arms spawn copies of release.sh, and step 3 of a real cut runs the
whole suite — it inherits `NODE_TEST_CONTEXT` from the parent test runner. With that set, a
`node --test` whose file **throws at load** prints nothing and **exits 0**. So step 1e's quarantine
guard read as green while checking nothing: any load failure of that guard file is invisible.

Measured (in #9104's review round 5): the guard copied into a scratch folder without
`./test-support/tmpscope`:
- no `NODE_TEST_CONTEXT`: rc 1, "Cannot find module './test-support/tmpscope'";
- `NODE_TEST_CONTEXT=child`: rc 0, no output.

#9104 worked around the symptom (it copies tmpscope so the guard loads). The underlying masking is
older and still present: any other load failure of that file would be swallowed the same way.

## The fix

1. **`tools/release.sh`** — `unset NODE_TEST_CONTEXT` in the early env-hygiene block (right after the
   existing `unset KOSMOS_ALLOW_VERSION_JUMP`), so every `node --test` this script starts runs as an
   ordinary run: a load failure is rc 1 and step 1e refuses. A real cut never has it set, so this is
   a no-op there. Placed with the other inherited-test-state strips; covers step 1e and any future
   `node --test` release.sh starts.

2. **`tools.release-gate.test.js`** — a proving arm. `git_sandbox` gains a `breakGuardLoad` option
   that removes the copied guard's `./test-support/tmpscope` (the card's exact measured repro, since
   the guard's first line is `require('./test-support/tmpscope')`). A new arm builds that sandbox and
   asserts step 1e **refuses before step 2** (matches the step-1e refusal line, does not reach
   `== 2. the version ==`, rc 1, version untouched). An **inline positive control** runs the same
   sandbox with the guard loading and asserts it reaches step 2 — so the pair is a contrast, not a
   single reading, and neither half depends on a sibling arm.

## What "done" looks like

- release.sh clears `NODE_TEST_CONTEXT` before step 1e. (done)
- A release-gate arm proves a guard that throws at load makes step 1e refuse. (done)
- The arm goes **red** on the pre-fix script (negative control) and **green** on the fix. (verified:
  red run reached `== 2. the version ==`; green run refused at step 1e)
- The full `tools.release-gate.test.js` stays green with no regression. (verified: 72 tests, 72 pass,
  0 fail, exit 0)

## Scope

Fix is scoped to release.sh (the one concrete offender the card measured). The pattern — a shell
script starting `node --test` while itself under a test runner — generalizes, but fixing every such
script is a larger blast radius the card did not measure; noted in the PR for follow-up rather than
swept here.
