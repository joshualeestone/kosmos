# autoheader-9661: kosmos#9661 item 1, a Kosmos automatic line is named in the told line

Stacked on resumetell-9649 (PR #9663); rebase on main once #9663 merges, then open the PR.

- engine/win32supervisor.js HEADER_RE also matches '[sent automatically on this computer' (the opening messages.js and
  musefront.js use for a Kosmos automatic line), so such a line lost in a crash is named by its header rather than counted
  as "no header Kosmos can name". It never gets the person's unanswered-count clause (that needs '[message from your operator').
- Test in engine/win32supervisor.tell-lost-9649.test.js; red with the old pattern (measured), 170/170 with the related suites.
- Item 2 of #9661 (measure the boot-time queueing premise on the Windows box) needs the box; not in this branch.
Weakest premise: the opening is only ever written by Kosmos (messages.js neutralises it inside message words, line 434).
