---
pre_challenge: true
method: challenge-loop
branch: winsandbox-10803-s2
diff_hash: 156aeb0901652769a7b2916b09e0bb1a565e1e38299701bec36db2623588cdde
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T00:10:35Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary: winsandbox-10803-s2 (kosmos#10803 slice 2)

**Iterations:** 4, blind (Opus, Sonnet, Opus, Sonnet).
**Converged:** round 4 has no blocker; its one warning is in the inert direction and stated.

### Iteration 1

Reviewer: fresh blind agent (Opus). Scope: the full diff against origin/main.

- [BLOCKER] A named world as the Mac supervisor exports it (three roots, no marker) read as a test board, so every
  launch in a named world lost its trust writes. FIXED: the rule re-derives the world's roots from the bare env and
  treats an exact match as the world's. Test added (the exported env, plus a control); perturbed red.
- [BLOCKER] AGENT_WORKFORCE_HOME set to the real home exempted the whole home. FIXED: a root that holds a home is never
  an exemption. Test added; perturbed red.
- [WARNING] TEMP or TMPDIR set to the home exempted it. FIXED, same rule. Tested.
- [WARNING] create dropped the record its own Windows launch had just written. FIXED: a record at or after create
  began is kept. Reasoned from source; no test.
- [WARNING] Removal from a test board could not take back a recorded line. FIXED: forgetFolder is exempt. Test added;
  perturbed red.
- [WARNING] Codex and agy refusals gave Claude's how-to. FIXED. Tested; perturbed red.
- [WARNING] Gemini, Grok, Qwen not guarded. Stated as not covered in the plan.
- [NIT] Links and 8.3 spellings. FIXED: paths resolve through realpath before comparing. Test (link); perturbed red.
- [NIT] create control could pass on any failure. FIXED: asserts the stand-in config was written.
- [NIT] Repeated wording in the refusal. FIXED.

### Iteration 2

Reviewer: fresh blind agent (Sonnet). No BLOCKER. It traced the Mac supervisor, the Windows boot shim, the board's own
process, a home-only board, the Mac pane env and setup.sh, and found every product path clean.

- [WARNING] An unreadable home refused a test board's writes into its own folders. FIXED: falls back to os.homedir,
  and fails closed only outside the board's own folders. Test (stubbed userInfo/homedir); perturbed red.
- [WARNING] The re-derivation depends on the caller's HOME. FIXED at the source: bin/agent-supervisor.sh now exports
  KOSMOS_PRE_WORLD_ROOTS with the roots (read loop shown to keep the JSON whole); re-derivation kept as fallback.
- [WARNING] A stale record (same key, older incarnation) blocked the launch's record, and create then dropped it.
  FIXED: a launch that newly wrote the line always records it. Test; perturbed red.
- [NIT] Env name spellings. FIXED: canonWorldNames before comparing.
- [NIT] real()/inside() edge cases all err toward refusing; left.
- [NIT] Refusal comes before name checks; left (a test board sees the home refusal first, which is the larger fact).

### Iteration 3

Reviewer: fresh blind agent (Opus). No BLOCKER. 19/19 tests; tests cannot reach the real home.

- [WARNING] The supervisor's marker export reached the shared tmux server's global env, so every later pane in every
  world inherited it. FIXED: the export is reverted (bin/agent-supervisor.sh is unchanged from main). The re-derivation
  in testboardhome covers the supervisor's children, which run with the same env that derived the roots.
- [WARNING] The launch record could replace a record of another key (a line still present), and recorded lines in an
  account's file, which removal (forgetFolder edits CONFIG()) never reaches. FIXED: a record of another key is kept;
  a launch records only when trust.forgetReaches(configDir). Tests; both perturbed red.
- [WARNING] The hooks check could ask about a file other than the one written. FIXED: one derivation for both; the test
  now points AGENT_WORKFORCE_CLAUDE_SETTINGS at the file. Perturbed red.
- [NIT] The link test passed silently when the link could not be made. FIXED: t.skip with the reason.
- [NIT] create's keep of its own launch's record is untested. Left: reasoned from source (both stamps are UTC ISO from
  one clock; a tie is kept).

### Iteration 4

Reviewer: fresh blind agent (Sonnet). No BLOCKER. It confirmed pre() for the Mac supervisor's named-world children,
default-world children of a test board, no product effects, and the createBegan comparison.

- [WARNING] forgetReaches compares paths from the board's env; a board with its own CLAUDE_CONFIG_DIR, or with
  AGENT_WORKFORCE_HOME and no AGENT_WORKFORCE_CLAUDE_CONFIG, records nothing. Inert direction (removal leaves the line,
  as before); no path records a person's line (recorded only on already:false). ACCEPTED and stated in the plan's Not
  covered, with the follow-up (a record that names its file).
- [NIT] saveConfig's bare false reads "could not write" on the backstop paths. Left: create refuses first with the
  sentence.
- [NIT] pre() re-derives per call. Left: only on a test board; the product returns before it.
- [NIT] No test for a board CLAUDE_CONFIG_DIR. FIXED: test added; perturbed red.

Converged: round 4 has no BLOCKER and its one WARNING is in the inert direction and stated.


## Validation
- Engine-wide suite on b71ba32a49, through the heavy queue (2868 files): 37038 tests, 0 failures in engine/. The 142
  failures were all in repo-root test files, which read paths relative to the folder they run from; the runner used
  a temp folder. Those 125 files rerun from the repo root on the same head: 1126 tests, 1125 pass, 0 fail, 1 skipped.
- Lints: engine.reachable, fixture-discipline, cli.exit-code-mapping-3628, engine/windows-tests-1777: pass.
- 19 perturbations, each red against the code at its stage.
- This Mac's real home checked before and after every run: unchanged (after the one test-call slip, undone and
  reported, recorded in the plan).
- After the PR opened, CI systemd-keepalive showed the gate refusing tools/test-linux-restart-async-live-6183.sh: its
  board (own data folder) would have written the runner's real ~/.claude.json. Fixed in the test, which now gives its
  board its own trust file and settings file under its temp root. Checked with the gate's own functions: with them,
  both targets stay in the temp root; without them, both reach the home (control).

### CI fix (after the PR): suite (node linux 2/3)
- [BLOCKER] The launch-record test read null on Linux CI: the runner sets CLAUDE_CONFIG_DIR, under which CONFIG() and the default-account file differ, so recordLaunchWrite rightly recorded nothing. FIXED: the test pins AGENT_WORKFORCE_CLAUDE_CONFIG (restored at the end) and asserts forgetReaches as a CONTROL. Old test under CLAUDE_CONFIG_DIR: 1 fail, the same TypeError; new: 13/13, plain and under CLAUDE_CONFIG_DIR with AGENT_WORKFORCE_HOME.
