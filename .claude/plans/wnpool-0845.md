# wnpool-0845: record prod 0.8.43 (shown) and 0.8.44 (none) so the 0.8.45 cut's pool check passes (kosmos#9779)

Finished when: `node tools/whats-new-pool.js prod-check` on main exits 0, for Mac (0.8.44) and Windows (0.8.43).

The pool on main recorded 0.8.42 on both platforms. 0.8.43 (which had a What's New) was never recorded, because the
next cut, 0.8.44, ran with KOSMOS_CUT_NO_WHATS_NEW=1, and #9802 only lets the very next version through. Made with the
tool, not by hand:

```
$ node tools/whats-new-pool.js prod-check   (before)
prod serves 0.8.44 but the pool records 0.8.42: its highlights are not recorded as shown, so this What's New may show them again. Run node tools/whats-new-pool.js build <version> and commit release/whats-new-pool.json and web/whats-new.json to main, then cut again (more than one version past the pool: if it showed no What's New, build names what to record by hand)
exit=3
what is new at c9f6bbdf43: 0.8.43 []
$ node tools/whats-new-pool.js shown 0.8.43 --promoted --from-history --ref=c9f6bbdf43
4 highlight(s) marked shown in prod 0.8.43 (read from git history at c9f6bbdf43)
exit=0
$ node tools/whats-new-pool.js shown 0.8.44 --promoted --none
prod 0.8.44 recorded with no highlights shown
exit=0
pool now: {'lastProd': '0.8.44', 'lastProdWin': '0.8.42'}
$ node tools/whats-new-pool.js prod-check   (after)
Windows prod serves 0.8.43 but the pool records Windows prod 0.8.42: its Windows-only highlights are not recorded as shown, so this What's New may show them again. Run node tools/whats-new-pool.js build <version> and commit release/whats-new-pool.json and web/whats-new.json to main, then cut again (one past the pool, but it showed a What's New at c9f6bbdf4361b4a6ec8f8cc53a7d63c29b48e404)
exit=3
$ node tools/whats-new-pool.js build 0.8.45 --out=<scratch file, discarded>   (records Windows prod from the site; web/whats-new.json untouched)
the pool cannot make a What's New for 0.8.45:
  - it has no highlights (1 to 5)
  - no highlight for mac (every chosen one is tagged for another platform)
  - no highlight for windows (every chosen one is tagged for another platform) (The pool was already updated to record Windows prod 0.8.43: commit release/whats-new-pool.json to main.)
exit=3
pool now: {'lastProd': '0.8.44', 'lastProdWin': '0.8.43'}
$ node tools/whats-new-pool.js prod-check   (after)
the pool records prod 0.8.44; prod serves 0.8.44; the pool records Windows prod 0.8.43; Windows prod serves 0.8.43
exit=0
```

0.8.43's frozen commit c9f6bbdf43 is the pin of Baron's 0.8.43 cut (hold m9032, lift m9042); the tool refuses a commit
whose What's New is for another version, and it read 0.8.43's there. The build run's output file was a scratch file and
is not committed: only the pool's Windows record moved (lastProdWin 0.8.42 to 0.8.43, no Windows-only highlight to mark).
Its exit 3 is that the pool has no pending highlight for a 0.8.45 What's New, which is for the cut to decide, not this.
