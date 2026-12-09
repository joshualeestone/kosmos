# repohistory-10157: name the checkouts whose history is only on this computer (kosmos#10157 item 2)

## Done looks like

"Download your Kosmos" leaves every .git folder out of the zip. A person moving off a computer must therefore push
their code checkouts first, and today nothing tells them which ones need it. When this is done:

- The Settings export section names, under the Download button, the checkouts whose history is only here (no remote),
  those with branches holding commits no remote has, and those that could not be checked.
- LEFT-OUT.txt inside the zip opens with the same list, before the long list of skipped files.
- Nothing outside the exported folders is touched, no program a checkout names is run, no dialog is raised and no
  other computer is reached, whatever a checkout's files, links or settings say. A checkout that looks unusual is
  refused and shown as "could not be checked", never silently dropped, and an incomplete check is said as such.

## Design

- engine/repohistory.js: finds the repositories from the export's skipped list ("git internals"), checks each .git
  before any git call (unsafeToOpen: links, other drives, includes, worktree settings, alternates, partial clones,
  raw bytes), then runs four read-only git commands with a stripped environment (no GIT_*, no system or personal
  settings, no transports, no lazy fetch, a fixed working folder). Budgets: 4 s for the page, 20 s in the zip.
- engine/dataexport.js: starts the check before the files stream and writes its section at the top of LEFT-OUT.txt.
- server.js: the page summary carries the result; a click's look shares a running summary and skips git.
- web/index.html: exportReposLine renders the list (5 names, then "and N more"), linked to the Download button.

## Decisions (each reversible in a commit)

- A remote whose URL is a folder on this computer counts as a remote. Weakest premise: such a remote may be the
  only copy. What would change it: one real case; then say "its only remote is on this computer".
- A checkout owned by another account is refused by the check itself (git skips its own ownership check for a
  .git named with --git-dir), shown as "could not be checked (it belongs to another account on this computer)".
- The whole .git is walked for links (git reads loose objects), at the cost of refusing a .git over 200000 entries.
- Residual, stated in the code: an agent writing in a checkout between the check and git's reads.
- git is the first absolute git on the board's own PATH. That PATH is trusted: it is what starts every agent and
  tool on the board, so a writer to a folder on it already controls the board. Weakest premise: nothing here checks
  who can write to those folders.
- The tests use real git, as 33 other test files in this repo do; a machine without git is not a supported test host.
- The safety argument rests on a list: every file git reads as a path for rev-parse, remote, for-each-ref and
  rev-list. As known, checked against git 2.53: a .git file (gitdir:), commondir, objects/info/alternates, config
  include/includeIf and core.worktree, reftable/tables.list, and links anywhere in .git. Each is resolved inside the
  export or refused; reftable repositories are refused outright (cl-14, reproduced). Weakest premise: the list is
  what we know, not what git guarantees; a file a later git adds is a gap until it is listed in the header too.

## Verified by

engine/repohistory-10157.test.js (real git, with controls that fail when each fix is taken back out),
server.export-10088.test.js, web.export-10088.test.js, the dataexport tests, and the shot screen
settings-export-repos-10157 in docs/browser-checks/mobile-shots.js.
