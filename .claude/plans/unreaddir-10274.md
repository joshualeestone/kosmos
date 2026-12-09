# unreaddir-10274: say which subfolders Kosmos could not open (kosmos#10274)

Branch: unreaddir-10274, from origin/main 74e41ec4bb. Owner: Ice Cream Kitty.

## Why
Seen on the served 0.8.54 (throwaway board, 2026-12-09 05:13 CST): a file inside a subfolder of mode 000 is on disk,
is not on the project's Files list, and nothing says why. The card's done-when: "a file in a project folder ... that is
on disk either shows, or is listed with a plain reason it cannot be shown".

## Change
1. engine/projects.js listFiles: a subfolder whose opendir fails with EACCES or EPERM, or that opens but cannot be
   entered (accessSync X_OK refuses, not on win32), is named once (relative path, walk order) and walked no further,
   and is not recorded as read in full. The answer carries unreadFolders (at most UNREAD_FOLDERS_SENT = 20) and
   unreadFolderCount when there is any; the stamp includes the list, so a page that polls repaints when a folder opens.
2. web/index.html: pjDocsUnreadSays(body) gives the sentence ("Kosmos is not allowed to open the folder X, so the
   files in it are not listed"; no cause named, since EPERM is also macOS's privacy controls). View All
   (PJ_DOCS_VIEW_UNREAD, beside its partial flag) says it in its message under the list, partial first, kept after an
   open. The project page's Files box says it in its own line under the list (#pj-docs-unread, grid row 4 in both
   layouts, Mona's review), which an open never touches; an empty list says it in the message above instead. Every
   failed read and every project switch clears it.
3. Tests: server.unreaddir-10274.test.js (mode 000 arms with readable controls, ENOENT/ENOTDIR vs EACCES/EPERM, the
   20 cap) and web.unreaddir-10274.test.js (sentences, paint and reset pins, the open handlers keep the note). The
   handler tests web.files-linux-download-5881 and web.win32-board-copy pass the two new free variables.

## Not in scope
The iPhone Files screen (native); an agent's own Files (flat, maxDepth 0, never walks a subfolder); folders too deep
to walk (a limit, said by the partial-list note's family, not a refusal); a read error partway through a subfolder
(the walk keeps what it read; unchanged).

## Controls run
- Engine line removed: all 4 server arms fail. ENOENT exception removed: only its own arm fails.
- Rail open handler without the note: only the open-handler arm fails, naming pj-docs.

## Review log
- Round 1 (Opus, blind): no blocker. W1 every opendir failure was named as a permission: now only EACCES and EPERM
  (passing codes, I/O errors and a gone folder are not), with arms for ENOTDIR, EMFILE, EAGAIN, EIO. W2 the stamp
  assertion could not fail (files changed too): new arm with an EMPTY locked folder, same names both ways; removing
  the stamp part turns exactly that arm red. N1 the rail's download line was not pinned: the pin now counts 6, and
  dropping the note from that line turns it red. N2 clears were counted, not paired: each reset must have the note's
  clear within 160 characters (declarations skipped).
- Round 2 (Sonnet, blind, whole branch): no blocker, no warning. N1 a folder that lists but cannot be entered
  (mode 444) dropped its files silently: now named once (stat EACCES/EPERM under a subfolder), arm with control;
  removing the rule turns exactly that arm red. N2 the many-folders arm left a temp folder: removed in its finally.
  Left as is and named: a read error partway through a folder keeps what it read and says nothing (unchanged).
- Round 3 (Opus, blind, whole branch): no blocker. W1 the round-2 per-file rule named a non-enterable folder's
  readable children (opendir EACCES through the parent) and missed the folder when it held no file. W2 that folder
  was still pushed to readInFull, so firstseen dropped its files' first-seen times. Both fixed by one check: after a
  subfolder opens, accessSync X_OK; EACCES/EPERM names the folder, walks none of it, and does not record it read in
  full (not on win32, no execute bit). The per-file rule is gone. Arm: the reviewer's a/c/e tree names exactly a, c, e
  and readInFull holds neither a nor c; removing the check turns the r2 and r3 arms red. N1 "showing the newest N"
  dropped "the newest" only for a cut-short walk: now also when folders were skipped (8627 pin updated). N2 no
  non-permission stat arm: moot, the stat path no longer names anything. N3 a folder named "x and y" reads as two in
  the sentence: accepted, cosmetic, textContent.
- Round 4 (Sonnet, blind, whole branch): no blocker, no warning. Converged. Nits accepted as is: a folder name is
  printed raw (a name with ", " or " and " reads ambiguously); the rail's note keeps the previous project's value
  until the next answer, exactly as the partial flag does.
- Round 5 (Opus, blind, whole branch incl. shot screens and trailers): no blocker, no warning; both trailers true. N1 EPERM
  is also macOS privacy controls, so "its permissions" named an unchecked cause: reworded to "is not allowed to open".
  N2 this Change section was stale: rewritten. Then Mona's design review moved the Files box line under its list (its
  own element). Found while doing it: web.project-page.test.js lifts pjLoadDocs and was red on the branch since round 1
  (pjDocsUnreadSays not in its helper list); no round and none of my runs included it. Fixed, and every test naming the
  Files lists or the project grid now runs: 130 of 130.
- Mona's design review: approved after the move and the new words. Her optional nit (on the iPhone the folder name
  breaks at its hyphen) is left as is: a non-breaking hyphen would make a copied name differ from the real folder, and a
  long path has to wrap on a phone.
- Round 6 (Sonnet, blind, whole branch): no blocker, no warning; trailers checked against the gate (rc 0). N1 the line
  started `hidden` and was unhidden as it filled, which a screen reader may not announce: now emptied, never hidden,
  collapsed by :empty in both layouts as the message above is (control: putting hidden back turns its arm red). N2 the
  records check has no unread case: accepted as a measured risk; the shots show the line with the list on a phone.
  Both named browser checks rerun on the change: 18 and 72 passed.
