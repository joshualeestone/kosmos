# gitfinder-8451: two of #8451's stated limits

Renet Tilley, 2026-12-13. Branch `gitfinder-8451`, off main. Card: kosmos#8451 (Splinter assigned it 17:04 CST, after
Homer released it; Homer stays the Windows tester).

## What the card still lists

From Homer's 12-05 comment after PR #10021 (and #10118):

1. The Git finder reads git.exe only (Claude Code also git.cmd/git.bat). **Built here.**
2. A `..` from a drive root into Git's folder is followed only after a POSIX cd (per-user Git only). Not built: see below.
3. /tmp's shared mount may come from another running Git Bash. Not built: see below.
4. The Windows arm of hookscripts-5774's 12 POSIX-path tests. **Three of the twelve built here; nine still owed.**

## 1. Which programs on PATH count

`gitBashRoot` took the first git.exe on PATH, as the builds Homer read did (review 4 of #10021 noted that they ALSO
took git.cmd and git.bat, and looked in the start folder first). Every Claude Code installed on this Mac, 2.1.336 to
2.1.346, now carries the sentence "only git.exe counts; git.cmd and git.bat wrappers are skipped". So the rule changed
between builds, and an agent can run either.

**Call:** name the folder each rule finds. `gitBashRoot(env, exists, programs)` takes the list of programs that count
(default `['git.exe']`, unchanged), and `gitBashRoots` returns the folders for git.exe only and for any of git.com,
git.exe, git.bat or git.cmd (review 3: #10023's comment in the same file read the finder as taking all four, so which
rule the Git Bash lookup uses is not known). `gitBashPaths` names a POSIX path under each. For a deny guard one name too
many is harmless and a missing one is a hole, so the union covers either rule. When only one rule finds a folder, in
any env the reader checks (the board's, the settings env, each settings tier), the word is reported (reviews 5, 7): what Claude Code runs then is not known, and before this branch a git.exe
rule that found nothing was reported too. **The cost, accepted (review 6):** with Git outside Program Files and a
git.cmd, git.bat or git.com shim earlier on PATH in a folder with no ..\bin\bash.exe, every POSIX-rooted word is now
reported where the git.exe rule alone named a folder before. Rejected: naming whatever was found, since an unknown
Git Bash is then guessed rather than reported. What would change it: reading Claude Code's own finder code.

**Rejected:** picking one rule, since neither is verified.

**Weakest premise:** the sentence is read from the binary's strings, not from its finder's code, which is not readable
here. It could belong to a different git lookup. The union does not depend on which: it names both.

**Still not covered:** a lookup in the start folder first. Stated in the comment.

## 4. A Windows arm for three of the twelve POSIX-path tests

`engine/hookscripts-win32-5774.test.js` runs the same command shapes with Windows folders (C:\A the agent folder,
C:\H the home), on Windows only: `pathsOfWords` reads `process.platform` and has no seam for it. On Windows a relative
word is also named in its Git Bash forms, so each case asserts that the expected path is AMONG those named; the empty
and unsafe cases are asserted whole. POSIX-rooted words depend on where Git is installed on the machine that runs the
test, so only the drive form (/c/x) is asserted; startcommands.gitbash-8451.test.js covers those through its seams.

It ports the splitter test and reviews 4 and 5, and within those only the cases whose expected paths are not
POSIX-rooted. **Still owed:** the Windows arm of reviews 6, 7, 8, 10, 16, 17, 19, 23 and 25, plus the cases of the
three ported tests that this file left out (for example the joined-line wrapper, `bash < in.sh`, the two `bash -c` with
cd forms, the `*.sh` pattern, the redirection-target negatives, `rm /tmp/*.log`, `env -S`, `node --max-old-space-size`,
`bash -ce`, and the `commandsIn` block; the full set is what the two files differ by). They are not built here because every expected path must be written blind on a Mac and checked by
a Windows run; three tests were enough to show the method holds. Item 4 stays open on the card for the rest.

The name carries `win32`, so tools/windows-tests.js selects it for the Windows CI job. Its expected paths were written
on a Mac; Homer ran the file on Windows at ba7601c1da on 12-13 (3 pass, 0 fail, 0 skipped), the first run anywhere.

## Not built, and why

- **2 (`..` from a drive root):** it matters only for a per-user Git installed inside a folder the agent can write,
  and following it needs every drive root's parent treated as Git's folder after any cd. Left stated.
- **3 (/tmp from another Git Bash):** the mount belongs to whichever Git Bash process of that install started first,
  which Kosmos cannot see from a settings file. Left stated.

## Checks

- `startcommands.gitbash-8451.test.js` new case: both folders named; the CONTROL (`gitBashRoot` alone) names only the
  git.exe one; when only one rule finds a folder, in any env (review 7: a settings tier too), the word is reported;
  an env where neither finds one adds nothing; a Program Files Git still wins. Removing the any-git
  rule from `gitBashRoots` fails it.
- The guard files that pin the finder's PATH split (win32-separator-guard, windows-coupling-audit-1732) pass unchanged.
