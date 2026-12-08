---
pre_challenge: true
method: challenge-loop
branch: roots-forms-10128
diff_hash: 8ba2dcf68d0813a90c212f8e650ea053259360fc30b5bbf17b68ef573af2cd8c
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-08T12:39:56Z
iterations: 11
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4, one blind reviewer at a time (Sonnet, Opus, Sonnet, Opus; rounds 3 and 4 on the whole branch). Stacked on roots-around-10122 (#10127); the hash is against main.
**Converged:** yes. Round 4 found no BLOCKER and no WARNING. Every finding, from the plan:

#### Iteration 1: Round 1 (Sonnet, blind)
- [BLOCKER] (measured) The kosmos-*/tmux-* name check under a temp folder read the raw spelling with path.relative, so
  \\?\C:\Temp\kosmos-x (and every other form) read as the sandbox's own. Fixed: the name is read in the mapped spelling;
  a test runs every form, kosmos-x refused and a folder of the tester's own accepted (plain form as the control).
  Mutant: the name check unmapped turns it red.
- [WARNING] Other spellings: \\.\C:\x now mapped (the device form). \\localhost.\C$, this computer's own name and
  \\::1\ stay as stated limits (Rejected above): no host name for a report written on another machine.
- landing()'s prefix strip turned \\?\UNC\server\share into UNC\server\share. It now goes through winLocalForm.
- [NIT] .. inside \\?\ is folded by text; harmless (no real folder is named ..). Accepted.
- [NIT] \\?\C: with no separator is C:, the same as the plain form. Accepted.
- [NIT] The forward-slash form is checked through report and trustedOwn (callers convert slashes first). Accepted.

#### Iteration 2: Round 2 (Opus, blind)
- No BLOCKER. Every WARNING below was also on the base branch (measured by the reviewer), but each is the card's class.
- [WARNING] (measured) The test did not guard relation()'s own mapping. Fixed: a case caught only as 'around' (data at
  C:\Windows, around the system Temp). Mutant: relation's mapping removed turns it red.
- [WARNING] (measured) A bare \\?\C: or \\.\C: became drive-relative C: and was accepted. Fixed: it is C:\ (round 1's
  NIT accepting it was wrong: \\?\C: names the volume's root).
- [WARNING] (measured) \\.\UNC\ was not mapped. Fixed, with \\?\UNC\.
- [WARNING] (measured) \\localhost\ADMIN$ and other own shares were accepted. Fixed by refusal, not mapping: a spelling
  that names this computer but cannot be mapped to a drive path (another own share, a volume or device path) is never
  the sandbox's own (winUnmapped, in trustedOwnAt). Another computer's share is judged as written (control).
- [WARNING] (measured) 127.0.0.2 and the rest of 127/8 were not mapped. Fixed: every 127.x.x.x is loopback.
- [WARNING] (reasoned) The mapping ran after realFromNearest, so a Windows host read links through a share access
  first. Fixed: map first, then resolve links.
- [WARNING] (measured) landing() turned \\?\Volume{guid}\x into a relative path. Fixed: an unmapped \\?\ form stays
  absolute, so it is never read as relative to the link's folder.
- [NIT] A SystemRoot written as \\?\E:\Win dropped its Temp. Fixed: SystemRoot goes through winLocalForm.
- [NIT] landing's mapping also runs on Mac and Linux. Accepted: no realistic effect (reviewer).
- Mutant: winUnmapped removed turns the new refusals red.

#### Iteration 3: Round 3 (Sonnet, blind, whole branch)
- No BLOCKER. Measured, no false alarm: localhost2, 127host, 127.0.0.1.example, Z:\a$\x, \\server\share$\x and a
  remote \\?\UNC\ are all left as written and accepted.
- [WARNING] (measured) Other loopback spellings passed: localhost., 127.1, the ipv6-literal.net name for ::1. Fixed:
  one WIN_LOOPBACK pattern used by the mapping and the refusal; the test runs each, with localhost2 and 127host as
  controls. This computer's own name stays a stated limit (Rejected).
- [WARNING, low confidence] (reasoned) A sandbox folder that is a junction onto a volume (\??\Volume{guid}) is now
  refused. Decided: refused on purpose. A volume path cannot be judged against the real folders without the disk,
  so it fails in the safe direction; a tester can point the variable at the drive path instead.
- [NIT] Two comments on one line, and the export layout. Fixed.
- [NIT] winUnmapped runs on the landing path too. Accepted: correct, and the cost is negligible.

#### Iteration 4: Round 4 (Opus, blind, whole branch)
- No BLOCKER, no WARNING. Converged. Six of seven mutants red; no false alarm on the reviewer's list (wsl.localhost,
  wsl$, E:\a$\b, remote UNC); posix paths unchanged.
- [NIT] The SystemRoot mapping had no test (the seventh mutant stayed green). Fixed: one assertion.
- [NIT] \??\C:\ was not mapped in winLocalForm though landing() reads it. Fixed: mapped to \\?\ first.
- [NIT] Rarer loopback spellings (decimal or hex 127.0.0.1, a trailing dot on an address, IPv4-in-IPv6, a zone id)
  are accepted. Not added: the comment now says "the common loopback spellings"; same class as this computer's name.
- [NIT] The name check still reads links on the raw spelling on a Windows host; the answer is right because it maps
  what comes back. Accepted.
- [NIT] The test comment over the refusal list was inexact. Fixed.

Restamped 2026-12-05 22:42 CST after rebasing onto #10127's new head b33b2fcd4c (main with #10171): this branch's own change is the same (git patch-id --stable 8846136587 before and after), so no review round reruns. Release-tree reading (Baron, m10452), working directory inside a copy at <account temp>/kosmos-release.<x>: 64 tests, 57 pass, 0 fail, 7 skipped.

#### Iteration 5 (after the rebase onto main e39086a6cb, 2026-12-07)

Main had gained kosmos#10210 in both files. Conflicts resolved by hand: the module.exports line (main's list, with
readKeychainItem, plus this branch's winLocalForm and winUnmapped) and the test file (both sides' new tests kept).
Compared line by line with the reviewed change: only the exports line differs. One blind round, Opus, over this
branch and the one built on it (roots-rest-10018), as they would merge.
- The rebase: clean. Measured by the reviewer: main's 18 exported names all present plus the two new ones, none
  twice; main's 66 tests all present once, 67 here; the test diff is a pure append, so no #10210 test is edited.
  No code here assumes the old Mac exit or the old wording of the Keychain row.
- [WARNING] deferred to kosmos#10018, not a regression: an admin share reached by this computer's OWN name
  (\\MYPC\C$\Temp) is still read as written, so a shared folder spelled that way flags nothing. Before this branch
  every such spelling passed; this branch's test pins "\\server\C$" as left as written. Weakest premise of
  deferring: that nobody sets a data folder by the computer's name before the follow-up lands.
- [NIT] deferred, two: a doubled separator after \\?\UNC defeats the mapping (Windows likely refuses that spelling;
  reasoned); a comment says winLocalForm runs after the separators are backslashes, and landing() calls it as given
  (no wrong verdict found).
- tools.print-roots-9942.test.js on this head: 67 tests, 60 pass, 0 fail, 7 Windows-only skipped.

## This pull request now carries two reviewed pieces (restamped 2026-12-08 06:39 CST, proof only)

Pull request #10181 (`roots-rest-10018`, kosmos#10018 items 3 to 6) was stacked on this branch and was merged INTO
it on 2026-12-07 at 13:37 CST, not into main. So this branch's diff against main is both pieces, and the hash above
is restamped over both. No line of code changed for this restamp.

- **Piece 1, this branch's own change:** the five iterations above. Its diff, cut at a5ab3c41d5, still gives the hash
  those rounds stamped (027cd1d1..., recomputed today).
- **Piece 2, roots-rest-10018:** six iterations, converged, in `.claude/plans/roots-rest-10018-pre-challenge.md` on
  this branch (five rounds, Sonnet and Opus alternating, the last two on the whole branch, and one round after its two
  rebases). That file's hash was taken over BOTH pieces against main, and it still matches today (8ace5d8d...,
  recomputed): nothing in either piece has changed since its last round.
- **Rounds after the hand-resolved rebases:** two, one in each loop (iteration 5 above, iteration 6 there), each a blind
  Opus round over both branches as they would merge.
- [WARNING] deferred to kosmos#10018, from piece 2's last round and still open: two variables that move a sign-in place
  the second piece adds have no row. The file header states that limit.

## Final ledger
0 blockers open. One warning deferred to kosmos#10018, named above. 11 iterations in two loops.
