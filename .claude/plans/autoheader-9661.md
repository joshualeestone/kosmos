# autoheader-9661: kosmos#9661 item 1, a Kosmos automatic line is named in the told line

Stacked on resumetell-9649 (PR #9663); rebase on main once #9663 merges, then open the PR.

- engine/win32supervisor.js HEADER_RE also matches '[sent automatically on this computer' (the opening messages.js automaticWake
  writes for a Kosmos automatic line), so such a line lost in a crash is named by its header rather than counted
  as "no header Kosmos can name". It never gets the person's unanswered-count clause (that needs '[message from your operator').
- Test in engine/win32supervisor.tell-lost-9649.test.js; red with the old pattern (measured), 170/170 with the related suites.
- Item 2 of #9661 (measure the boot-time queueing premise on the Windows box) needs the box; not in this branch.
Weakest premise: the opening is only ever written by Kosmos (messages.js neutralises it inside message words, line 434).

## Review 1 (blind, whole branch, after the rebase onto c42c93e27c, 21:20): no blockers, no warnings, two nits
- [NIT] the test typed the time label by hand ('7:15 PM'); real lines carry a zone. FIXED: the label is built with
  messages.js operatorNowLabel('America/Chicago', <fixed date>) -> "7:15 PM CST", so a label that ever carried a ']'
  would show here. 38/38.
- [NIT] HEADER_RE's automatic branch accepts anything after "computer". KEPT: messages.js refuses that opening inside
  message words, which is this plan's stated weakest premise.
- Control (measured, not reasoned): main's engine/win32supervisor.js with this test, in a throwaway worktree: both
  #9661 arms red (36 pass, 2 fail).

## Review 2 (blind, whole branch, 21:21): no blockers, no warnings, one nit. CONVERGED.
- [NIT] the told line's "To read them" sentence gives no reader for an automatic line, so `kosmos inbox --since` might
  not find it. REJECTED on evidence: the inbox lists automatic lines, marked "[sent automatically, not typed by the
  person]" (server.js:20814 and 20839), which review 1 also cited. Nothing to change.

Validation: test:pre-pr on 6d2df71f7a (queued turn 21:28:48 to 21:30:12 CST): 1299 tests, 1295 pass, 0 fail, rc=0.
