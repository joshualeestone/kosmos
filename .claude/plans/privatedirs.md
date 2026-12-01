# privatedirs: folders Kosmos keeps under the temp directory are private and ours before use

Security hardening item (detail private).

Finished means: the three folders Kosmos keeps state in under the temp directory (the agent browser's output, the
report hook's throttle folder in both its shell and Node forms, and the Antigravity report bridge's markers) are each
used only after one check: made owner only (0700), a real folder (never a link), owned by this user, tightened to 0700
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
