---
pre_challenge: true
method: challenge-loop
branch: winchat-10589
diff_hash: 0a7b319f7450234f0046a7aed52b0834cea2e626b2cbd1832a95e00b829b1b1c
validation: passed (engine/win32launch.chat-10589.test.js and the five main()-driving and agentchat files, 152 tests, 0 failed, 1 skipped; every test file naming the touched code, 58 files, 1847 tests, 0 failed, on macOS at round 1; the PR's Windows shards run them on Windows)
subdir_audit: passed
timestamp: 2026-12-09T17:26:15Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10589: a Windows Claude agent launches with the chat plugin decided for it (off, DISCORD_STATE_DIR on Kosmos's
empty chat folder), as #10574 does on Mac and Linux. Stacked on #10574 (chatstate-10565, its own loop): the hash above
is against origin/main as the gate computes it, so it covers #10574's commits too; these rounds reviewed only this
branch's diff over chatstate-10565.

### Final Ledger

#### Iteration 1 (Opus 5.5, blind)
- [WARNING] engine/win32launch.chat-10589.test.js own-bot arm could not catch the likeliest regression (copying the Mac call's os.homedir() into main()): FIXED, the test now records launchFor's options and asserts no home; perturbation adding home turns it red.
- [WARNING] engine/win32supervisor.js: the chat step was skipped whenever agentPermission was injected, an invisible switch: FIXED, it is off only when agentChat is given and is not a function; four existing main() tests pass agentChat: null; a new arm holds that agentPermission alone still gets the step.
- [NIT] ensureRunning/supervise() builds no agentChat (nor permissionSettings, mcpConfig): REJECTED, nothing in production selects it; a comment there now says so.
- [NIT] inherited DISCORD_STATE_DIR passes through with no chat step: REJECTED, deleting it sends the plugin to the default folder, the bug itself.
- [NIT] ensureSettings asked twice in a fallback: harmless, left.

#### Iteration 2 (Sonnet 5.5, blind, whole branch)
- [WARNING] engine/win32launch.js chatFor: a step that threw or gave no folder fell back to no folder, the bug: FIXED, it now names noBotDir() with the permission file; a test holds throw, null and no-folder; removing the fallback turns it red.
- [NIT] the planted discord-chatown folder cannot be read without a home: a comment now says what it is for.
- [NIT] an injected agentPermission is replaced by the chat file when the default step runs: by design, pinned by a test.

#### Iteration 3 (Opus 5.5, blind, whole branch)
- No issues found at BLOCKER or WARNING. Launch paths, settings parity, fallbacks, env casing, test isolation and the other main()-driving tests all checked.
- [NIT] agentChat: undefined also turns the step off; no caller passes it. Left.
- [NIT] noBotDir() is not created in chatFor's fallback; the plugin either makes it or does not start, and stays off the other bot's folder either way. Left.
