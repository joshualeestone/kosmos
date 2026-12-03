# soonbound-9754: F4's first-ask bound has room on a slow runner (kosmos#9754)

**Problem.** `server.community-read-soon-5636.test.js`, "#5636 F4: soon=1 on a slow read answers 202 within the short wait", bounded the first `?soon=1` ask at 450 ms against a 500 ms fake read, with a short wait of 150 ms. A Windows runner took 460 ms (12-03 01:12 UTC, PR #9743's run), once.

**Decision.** Keep a bound, with room: the read is now 3000 ms and the bound 1500 ms. The second ask now comes 3100 ms later.
- **Rejected: dropping the bound.** A 202 alone proves only that the answer came before the read ended, and nothing else in the repo pins that the short wait stays short. Grep for `setSoonWaitMs` and `SOON_WAIT_MS` in `*.test.js`: only this file, and `engine.reachable.test.js` for exports.
- **Rejected: a win32-only bound.** It keeps a tight timing guess on a shared runner.

**Weakest premise.** That the 460 ms was runner speed and not a regression. There is one sample, and the file's first `fetch()` also pays Node's one-time load of fetch.

**What would change this.** A failure at 1500 ms.

**Proof it can still fail.** With the short wait set to 2000 ms, the test goes red: "waited ... 2041 ms".
