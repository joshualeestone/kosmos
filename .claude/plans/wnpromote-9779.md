# kosmos#9779: a release with no What's New must not leave the pool behind

## Done when
A version cut with KOSMOS_CUT_NO_WHATS_NEW=1 and promoted on both families needs nothing done by hand: the next cut's
prod-check exits 0, and the next `build` records it (lastProd and lastProdWin) with nothing marked. A release that did
show a What's New, one two versions past, or a commit this checkout lacks still stops it (3). Test:
tools.whats-new-pool-none-9779.test.js.

## The call
- `showedAt(version, root, commit)`: reads web/whats-new.json at the build's own commit (from its manifest) and asks
  engine/whatsnew.js problems() the app's own question. Missing, unreadable, or for another version = the app showed
  no window ('nothing'). A commit this checkout lacks = 'unknown', never 'nothing'.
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
That the app's window is decided by problems(obj, version) on the file at its build commit, the same on Windows. A
Windows build whose "also" was edited on a release branch is read at that branch's commit, as today; if that commit
was never pushed it is 'unknown' and still refuses.
