# kosmos#10128: print-roots reads \\?\ and admin-share spellings as the drive path

Stacked on roots-around-10122 (PR #10127), which changes the same file; rebase onto main when #10127 merges.

## Decision
- `winLocalForm(s)` in tools/print-roots.js, run on Windows after separators become backslashes and before
  normalize, in both samePath and relation. It maps `\\?\C:\x` to `C:\x`, `\\?\UNC\h\s\x` to `\\h\s\x`, and
  `\\localhost\C$\x` or `\\127.0.0.1\C$\x` to `C:\x`. Everything else is left as written.
- Every anchor goes through samePath or relation, so all of them follow (the card: "every anchor").

## Rejected
- Mapping this computer's own name (`\\MYPC\C$\x`): it needs os.hostname() of the machine being judged, and a report
  for win32 written on a Mac has none. Left as written; it reads as not matching, the same as today.
- `\\.\C:\x` (device namespace) and `\\?\Volume{guid}\x`: the card does not ask, and a volume path cannot be mapped to a
  drive without the disk. Left as written.
- `[::1]` as a host: no admin-share use seen; easy to add if one is.

## Weakest premise
That nothing else in print-roots compares Windows folders outside samePath and relation. A grep found the one other
comparison (`fold` near the darwin case-fold) is Mac-only.

## Tests
`kosmos#10128` in tools.print-roots-9942.test.js: three cases written plainly (the control: two must flag their rows,
one must flag none), then in five spellings that must flag exactly the same rows. Mutant: the mapping left out turns
it red on the first spelling.

## Review rounds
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
