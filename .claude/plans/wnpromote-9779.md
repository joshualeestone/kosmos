# kosmos#9779: a release with no What's New must not leave the pool behind

## Done when
A version cut with KOSMOS_CUT_NO_WHATS_NEW=1 and promoted on both families needs nothing done by hand: the next cut's
prod-check exits 0, and the next `build` records it (lastProd and lastProdWin) with nothing marked. A release that did
show a What's New, one two versions past, or a commit this checkout lacks still stops it (3). Test:
tools.whats-new-pool-none-9779.test.js.

## The call
- `showedAt(version, root, commit)`: reads web/whats-new.json at the build's own commit (from its manifest). 'nothing'
  is decided by structure only (review 1: never by today's engine rules): a web/ folder with no such file, a file that
  does not parse, or one naming another version whose "also" does not name this one. A file naming this version is
  'something' when today's rules pass it (read as before) and 'rejected' when they do not (review 2, 3: the build's
  own rules may have shown it, so a person decides, and the message names both ways, "it showed" first). A commit,
  folder or file bytes this checkout cannot read (not fetched, partial clone, git error) = 'unknown'. Only 'nothing'
  is ever recorded or let through by itself.
- `build`'s syncs (Mac and Windows) record a 'nothing' release with nothing marked, by themselves.
- `prod-check` (now `prodCheck(pool, env, root)`, so a test can give its own history) passes prod that is exactly the
  next patch past the pool when that release showed nothing, per family, with a note. Two versions past still stops:
  the one in between may have shown something only the served version cannot reveal.
- The promote, the prod cut and step-8 rerun stop telling people to run `shown --none` for it.

## Rejected
- Recording from the promote itself (Baron's first suggestion, and the card's): the promote does not serve (the Mac
  goes live at the next site deploy; Windows at publish-r2.ps1 -Promote), and the pool is a file on main, so the
  promote cannot commit it. Reading what prod serves, as build already does, needs no new writer and covers both
  families, including the Windows promote Baron named.
- A flag in the manifest saying "no What's New": exact too, but only for builds made after this change; reading the
  commit also covers 0.8.42 and every older build.

## Weakest premise
That the app opens no window for a file that names another version (engine/whatsnew.js problems(): "it is for X, not
Y"), on the Mac and on Windows, in every build this reads; that rule is older than the pool. A
Windows build whose "also" was edited on a release branch is read at that branch's commit, as today; if that commit
was never pushed it is 'unknown' and still refuses.

## Known, accepted (review 3 NITs, review 6, review 9)
- The reverse of 'rejected': an opt-out cut can ship a file naming V that its own rules rejected (no window), and if the
  rules are loosened before the next build it reads 'something' and is marked. Old behaviour (shownAt never checked the
  rules), and step 8's opt-out line names `shown V --promoted --none` for exactly that file.
- 'nothing' for a missing file trusts the manifest's dirty flag; the Mac bundle's flag cannot see an untracked
  web/whats-new.json. Unreachable while the file is tracked on main (since #3955).
- A file naming the served version that today's rules reject ('rejected') now stops `build` until a person records
  it, where the old code marked it. Rare (a rule change between that cut and the next build) and the safe direction:
  marking it would guess whether a window showed. Each message names the way forward for each answer.
- Under the opt-out, a file naming V whose highlights are all Windows-only shows no Mac window but reads 'something',
  so prod-check stops (3): the safe direction.
- A Windows version republished from a second build overwrites its manifest; the sync reads only the current one.

## Rejected (review 11)
- Walking back through every version between the pool and prod (each one's manifest on the site) so a run of
  opt-out releases records itself. Rejected for now: a version in between may be a staging-only cut whose manifest
  says nothing about prod, so the walk would guess. Instead every line that used to say "can wait" says to build
  before the next cut, and a gap refuses with the hand steps. Would change my mind: two opt-out releases in a row
  in practice.
