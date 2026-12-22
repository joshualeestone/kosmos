# mktoff-11116: Team-step shots and org-chart checks set the marketplace off on the board, not only in the page

kosmos#11116, follow-up to #11111 (PR 11117, merged). First built on marketon-11111, then rebased onto main as one
commit after 11117 merged in a later form (the reviewed history is tag mktoff-11116-pre-rebase). main's page stub
`marketplaceOff` stays for its 17 callers; this adds `marketplaceOffForThisRun` beside it. Splinter 12-14 17:35. Pete (#11113, web/index.html and
render-marketplace-10403.js) agreed no overlap, m15281.

## The defect

Under #11111 a board with no saved setting reads the marketplace ON. Four Team-step screens answered
`/api/marketplace-setting` as off in the browser only, so their board's team list (engine/catalogue.js readTeams,
keyed on the same switch) would still carry the catalogue's workflow teams once a catalogue held one.

## Change

- New `docs/browser-checks/lib-marketplace-off.js`: `marketplaceOffForThisRun(name)` requires a sandbox data root
  (lib-sandbox-guard), saves the switch off there through engine/marketplaceswitch, and on process exit puts back
  exactly the file that was there (or removes it). On SIGHUP, SIGINT or SIGTERM it restores at once and exits 128+n
  (after 3 s if Playwright's handler is closing the browser). A SIGKILL leaves it off: later B8 checks open New Agent
  but none takes the Team path, so nothing they assert changes.
- `render-orgchart-file-4559.js`, `render-orgchart-import-1280.js`: call it at load; drop the page-only stub; first
  check that the board itself answers `{ on: false, ok: true }` (that is what proves the board and the check named the
  same root).
- `tools/browser-checks.sh`: both run_one lines hand the check B8's own root, `AGENT_WORKFORCE_DATA="$sb7/data"`, as
  import-agent-flow already is.
- `mobile-shots.js` `create-team` and `nl-create-team`: one board serves every shot, so each saves the switch off
  through the person's own route (PUT /api/marketplace-setting from the page) in `go`, checks the answer, and puts the
  position it read first back in `after` (the documented pattern for a shot that writes a saved setting). The page
  stubs and their noServiceWorker go.
- README rows for the two org-chart checks say what they now do.

## Proof of "no workflow team"

The checks prove the board reads off. That off means no workflow team in the list is pinned by
engine/catalogue.workflowteams-10403.test.js. The mobile-shots board holds no catalogue, so its screen cannot show the
difference either way; the shot now writes the board's setting, so it will be right when one does.

## Left out / weakest premise

- The mobile `after` PUT is relative, so it relies on `go` leaving the page on the board's origin (both shots do). A
  failed restore is reported as `ERROR after`, not silent.

- A board that had no saved setting gets `{on:true}` written back after the two mobile shots (the route cannot delete
  the file). It reads the same, so later shots are unaffected.
- The org-chart checks now refuse to run against a non-sandbox data root (as every check that writes does). Run by hand,
  they need AGENT_WORKFORCE_DATA set to the board's sandbox root.
