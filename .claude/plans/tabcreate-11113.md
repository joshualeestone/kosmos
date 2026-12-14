# tabcreate-11113: New Agent asks whether the marketplace is on, however it opens

Card: kosmos#11113 (found in review of #11111). `marketRead()` was called only by `openCreate()`, so New Agent reached another way never asked. On `/?tab=create` that left `MARKET_ON` at its first value, false, so "Create a Team of Agents" opened the plain Team step even with the marketplace on. A kept form kept whatever the last `openCreate()` read, stale in either direction.

## Decision: its own PR, not folded into #11117
#11117 (default on) has converged and passed validation; folding this in would reopen its review. This fix stands alone: on main today it also matters to a board where `kosmos marketplace on` was run. It should merge before #11117, or with it. Both branches add an option to `run()` and an arm before `const ph` in render-marketplace-10403.js, so whichever lands second rebases over a small textual conflict (one more option, one more arm; compatible).

## The paths that open New Agent (measured in web/index.html)
- `openCreate()`: reads (unchanged). The first-run "Giddy Up" and "Create an agent" go through it; so does the `showTab('create')` inside it.
- `?tab=create` boot (`BOOT_TAB === 'create'`): did not read. Now calls `marketRead()` beside its `loadRoles`.
- `createEnter()` with a kept form (within `CREATE_KEPT_MS`): did not read. Now calls `marketRead()` before showing the form, since the switch may have moved since.
- No tab button or back/forward route reaches the create tab (searched `data-tab`, `popstate`).

## Tests
`docs/browser-checks/render-marketplace-10403.js`, both engines:
- `run()` takes `{ tabCreate: true }`: boots on `/?tab=create` and does not call `openCreate()`.
- `/?tab=create` with the switch on: the Team card opens the marketplace. CONTROL: switched off, it opens the Team step.
- A kept form: first open reads off, the switch moves to on, `createEnter()` within the window, then the Team card opens the marketplace.
- Mutants: each `marketRead()` removed turns its own arm red.

## Weakest premise
That the read lands before the person clicks the Team card. As on `openCreate()`, `MARKET_ON` is false until the answer arrives, so a click in that window opens the Team step. That is the existing behaviour of every path, not new here. A kept form comes back on the name step, so the person passes that step before reaching the Team card and the read almost always lands first; the check's kept-form arm jumps straight back to the kinds, a test-only shortcut, because it is about the read, not the way back.
