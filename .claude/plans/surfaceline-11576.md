# surfaceline-11576: render-settings-agy-3874 declares the page functions its New agent step runs

Card kosmos#11576 (Baron Draxum). The 0.8.68 cut went red on render-settings-agy-3874: after "Make a Gemini agent",
focus was on the page body, not in the New agent form. That came from #11555 (marketfront-11471), and Mona Lisa is
fixing it. No PR run had run the check, because `tools/bc-pr-select.js` did not select it for #11555.

## Measured (bc-pr-select.js on #11555 as it is on main, 8db9d6b9ac..848a21464f)

- **As main is:** 97 checks are selected, and this one is not among them.
- **With `panel-create` added to its surface line (the card's proposal 1):** the same 97. #11555's diff never names
  `panel-create`; it adds `mk-*` elements inside the panel.
- **Control:** with no surface token, a throwaway commit that touches the `panel-create` line selects the check through
  the `selector` rule (`selector panel-create`). A surface token for an id the check reads by getElementById adds
  nothing to what is already selected.
- **What breaks the check:** "Make a Gemini agent" runs `acctMakeAgentOn`, then `createEnter`, then focuses
  `#cstep-kind .nak-btn`. #11555 changed `openCreate`'s body. Declared alone, `acctMakeAgentOn` and `createEnter`
  select nothing on that diff; `openCreate` (or `cstep`) selects the check.

## Change

- `docs/browser-checks/render-settings-agy-3874.js` gains
  `// Browser-check-functions: acctMakeAgentOn createEnter openCreate`, the page functions the success card's
  "Make a Gemini agent" path runs.
- **After the change:** 98 checks on #11555's diff, the new one being this check (reason `function openCreate`).
- **Cost:** replayed on main's last 20 page commits, the check is selected on 5 of them. 3 are through `openCreate`,
  and 2 were already selected through the `selector` rule.

## Not built, decided with Splinter (12-19 23:27)

- **The card's proposal 2, a guard that every asserted id is on the surface line.** 234 of the 266 checks with a
  surface line leave out ids they read (1,476 ids). By the control above, those ids are already covered by the
  `selector` rule, so the guard would enforce data that changes no selection.
- **The class that let this through:** a check reaches a page function only through another function. Only an
  opt-in functions line, or a walk of the page's call graph, can see that. The call-graph walk goes on a new card,
  unclaimed.
- **The card's proposal 3** (adding checks to the standing list after 10 hosted runs) waits for the hosted Mac
  queue.

## Weakest premise

One PR was measured. The functions line covers this path only. Another check behind another function stays
unselected until its own line exists, or the call-graph card is built.

## Tests

- `node --test` on `browser-checks-pr-select-4119.test.js` and the other `browser-checks-*` and
  `tools.browser-check*` tests.
- The two browser-check gates, run under `bash -c` after committing.
- The selector runs above.
