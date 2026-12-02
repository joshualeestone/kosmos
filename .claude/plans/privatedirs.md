# privatedirs: folders Kosmos keeps under the temp directory are private and ours before use

Security hardening item (detail private).

Finished means: the folders Kosmos uses under the temp directory (the agent browser's output, the report hook's
throttle folder in both its shell and Node forms, the Antigravity report bridge's markers, the org chart read's working
folder, the Grok sign-in's socket folder and the git config read's working folder) are each used only after one check: made owner only (0700), a real folder (never a link), owned by this user, tightened to 0700
if an earlier version made it looser. A folder that fails is never used, never removed and never replaced: the agent
browser writes no config that launch; the report hooks and the bridge keep no state that run (each step there already
does without it when a write fails).

- engine/privatedir.js: ownedDir(dir), the rule. bin/agy-report-bridge.js keeps a copy (it runs without the engine);
  engine/privatedir.test.js holds the two to the same answers.
- engine/agentbrowser.js: the output root passes ownedDir before a config is written (outputDir's string is unchanged,
  so the orphan sweep still matches older servers by it).
- engine/kosmos-report-hook.js and install/kosmos-report-hook.sh: the throttle folder passes the rule, else it points
  under the null device, where every write, read and folder creation fails for every user.

Tests: engine/privatedir.test.js (the rule, the copy, and the Mac hook run for real against a planted link, with a
control showing the same event does write its mark). Perturbed: without the hook's check, that test fails.
Weakest premise: that every place these folders are used is covered by these three sites; a later reader should
search for os.tmpdir() and TMPDIR with a fixed name before adding a fourth.

## Review iteration 1
- A fourth site: engine/orgchartfile.js's fixed working folder for the org chart read now passes the same rule, and a
  refused folder answers unavailable (the read never runs in a folder that is not ours).
- In the shell hook every write on these paths silences its error before the redirection (bash applies them left to
  right), so a refused folder prints nothing; the test asserts it.
- A refused folder now points, in the Node hook and the bridge, under their own source file, where nothing can be made
  or written on any system (the null device was only shown to fail on POSIX). The shell hook runs only on a Mac or
  Linux and keeps /dev/null/..., which fails there.
- The rule requires exactly 0700 (an odd umask could have made 000, which the earlier test let through), in both copies;
  the copies are compared case by case on their own fixtures, the tighten path included; the shell test starts its
  control from a 0755 folder, as an earlier version left it.
- Accepted cost: a refused folder stays refused (nothing is ever removed or replaced), so that pane's working reports
  are not throttled while it lasts.

## Re-read of the other sites, and provider CLIs' working folders
- engine/agystatus.js and engine/agyusage.js: when a fresh private folder could not be made they ran agy in the temp
  folder itself; they now give up instead (the check or the read fails, as any other failure of theirs does).
- Read by eye, unchanged: museinstall.js and pdfpages.js (fresh private folders, give up on failure), orgchartcodex.js
  (fresh private folder, 0700), muserun.js (the agent's own folder).

## Splinter's two (12-01 11:28) and review iteration 2
- engine/grokaccounts.js: the Grok sign-in's socket is in a folder of ours (kosmos-grok, under the temp folder), named
  by grokSocketPath; a refused folder fails the start as a failed spawn does. Its test holds the longest Mac temp folder
  to the socket-path limit (the temp folder does not grow with the home folder).
- engine/restoreworld.js: git's working folder for reading a git config is a folder of ours (kosmos-git-read), with the
  ceiling at its parent, so git looks for a repository nowhere else; a refused folder answers "could not be checked".
- The agent browser says once, on the console, when it turns the browser off for a refused folder (seen on Windows;
  the Mac launch runs its config step with its output discarded, and prints nothing on failure by design).
- Tests now cover the refusal at the agent browser, the Node hook (with a control) and the bridge, each perturbed or
  shown against a link; the shell check re-checks after its chmod. Not separately tested: the org chart read and the
  git config read (their refusal answers through paths already tested for other failures).

## Review iteration 3
- agyusage: a folder that cannot be made now throws, which its caller answers as no reading without stopping the asking
  (a local failure is not a sign-out). agystatus keeps reporting it as a failed check (rare; noted).
- The shell test's Stop arm has a control that waits for the Stop's background mark, and the arm waits as long again.
- Tidy: dead tmpdir checks removed; grokSocketPath moved above startGrokLogin's doc comment; the older socket comment
  corrected.
- Accepted: the shell check runs mkdir and chmod on every hook event.

## Review iteration 4 (converged)
- Accepted cost, in full: with the report hook's folder refused, a Stop's first failed report is not retried and no
  failure note is written (both live in that folder), as well as working reports not being throttled.
- The browser's refusal line is tested to be said exactly once.
- Grok sockets an older version left directly in the temp folder are not looked for (the system clears its temp
  folder); said beside the new path.
