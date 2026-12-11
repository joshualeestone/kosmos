'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

// ⚠️ SANDBOX BEFORE REQUIRING, because these modules resolve their roots at load.
// This file's own first draft set the environment per test, AFTER the requires,
// and every adoption was refused with "Kosmos already looks after an agent by
// that name" -- the launch directory had been resolved once, to the real one.
// Same warning create.test.js opens with, learned again the hard way.
const test = require('node:test');
/* #5432: on a Linux host an agent's job is a systemd user unit. These tests read the job with create.readJob, which
   reads either, so they run on Linux too. */
const { skipOnWin32 } = require('../test-support/skip-on-win32');   // kosmos#8378: the arms that need launchd or tmux
const jobfix = require('../test-support/jobfixture');   // #5432: the agent's job as this platform writes it (plist / systemd unit)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'pete-adoptroot-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');
// #5432: on Linux the agent's job is a systemd user unit, kept in this sandbox too (a sandboxed board without it refuses
// every systemd call, so a create ends partial on a Linux runner). macOS and Windows never read it.
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = require('node:path').join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'support');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'bin', 'claude');
/* 🛑 THE CODEX BINARY NEEDS THE SAME SEAM, AND ITS ABSENCE MADE THIS FILE
   DEPEND ON THE DEVELOPER'S MACHINE (#1359). Six variables were sandboxed and
   this one was not, so `resolveBin('openai')` fell through the env override to
   the vendor path and found the operator's real Homebrew codex. (`'openai'`:
   `resolveBin('codex')` returns `{bin: null}` and could not have found
   anything, as the guard below says at length.)

   ⇒ Every green in this file was partly a statement about this Mac: a runner
   without codex installed would have failed, and where it passed it was naming
   a real binary rather than the stub.

   📌 MEASURED ON THIS BASE, and the earlier figure in this comment was stale.
   It said "four tests FAIL" with the seam pointed at nothing; that was true
   before the guard below gained its runner-binary rows, and I did not re-measure
   after a rebase. Current behaviour with `AGENT_WORKFORCE_CODEX_BIN` pointed at
   an absent path: the guard REFUSES AT MODULE LOAD - 1 test, 1 fail, nothing
   else runs - which is the contract it states. ⭐ Refusing before any work is
   the improvement; a count of failing tests means work already happened. */
process.env.AGENT_WORKFORCE_CODEX_BIN = path.join(SANDBOX, 'bin', 'codex');
/* #3519: the gemini and grok runner binaries need the SAME sandbox seam as codex,
   or adopting a GEMINI.md folder (or an AGENTS.md folder hinted as grok) would fall
   through to the operator's real /opt/homebrew/bin/gemini|grok -- the exact
   machine-dependence the codex seam comment above records. Both are proven inside
   the sandbox by the module-load guard below. */
process.env.AGENT_WORKFORCE_GEMINI_BIN = path.join(SANDBOX, 'bin', 'gemini');
process.env.AGENT_WORKFORCE_GROK_BIN = path.join(SANDBOX, 'bin', 'grok');
for (const d of ['workers', 'LaunchAgents', 'home/.codex', 'support', 'bin']) {
  fs.mkdirSync(path.join(SANDBOX, d), { recursive: true });
}
// kosmos#8378: a stub this platform counts as runnable (on Windows a .cmd beside it; test-support/runnerstub.js).
for (const b of ['claude', 'codex', 'gemini', 'grok']) require('../test-support/runnerstub').writeRunnerStub(path.join(SANDBOX, 'bin'), b);

const discover = require('./discover');
const create = require('./create');
const status = require('./status');
const store = require('./store');

/**
 * 🛑 REFUSE TO RUN IF THE SANDBOX DID NOT TAKE. This file writes launchd jobs and
 * worker folders, and `create.js` resolves `AGENTS_DIR` AT MODULE LOAD:
 *
 *     const AGENTS_DIR = process.env.AGENT_WORKFORCE_LAUNCH || <real LaunchAgents>
 *
 * In a multi-file `node --test` run the files share a process, so whichever file
 * requires `create.js` FIRST decides that constant.
 *
 * ⚠️ THAT SENTENCE IS FALSE ON THIS MACHINE AND THE GUARD IS STILL WORTH KEEPING
 * (#1359). node v25.6.1 runs `--test-isolation=process` by default, so each test
 * FILE gets its own child and its own module registry. Measured with a two-file
 * probe: an env var set in `a.test.js` reads `undefined` in `b.test.js`.
 * ⇒ The pollution incident recorded below really happened, but per-file isolation
 * means it cannot recur by THIS mechanism on this node. Kept because the guard
 * costs nothing, older node and `--test-isolation=none` do share a process, and
 * a guard that is currently unreachable is the cheapest kind to own. Left as a
 * correction rather than a rewrite so the original reasoning stays legible. This file sets its
 * environment before its own requires - and that is not enough, because an
 * earlier file may already have loaded the module against the real paths.
 *
 * ⚠️ MEASURED, NOT HYPOTHETICAL: running the full suite put four real plists into
 * the operator's `~/Library/LaunchAgents` -- com.kosmos.agent.scoutboth,
 * .scoutclaude, .scoutcodex, .scoutsetup -- named for the fixtures below and
 * pointing at temp directories that no longer exist. They were never loaded, so
 * nothing ran, and that was luck rather than design.
 *
 * ⇒ SILENT POLLUTION BECOMES A LOUD FAILURE HERE. A test that cannot isolate
 * itself must not run at all, and it must say why rather than skipping quietly.
 */
/* 🛑 BOTH ROOTS, AND IT NAMES EVERY ONE THAT FAILED. The first version of this
   guard checked only the LAUNCH directory. It worked - for the wrong reason: this
   file happens to set LAUNCH and DATA together, so gating on one incidentally
   gated the other.

   ⚠️ THAT IS A COINCIDENCE, NOT A DESIGN, and it is the worst kind of guard to
   inherit BECAUSE IT PASSES ITS OWN TESTS. Split those assignments into different
   files and it goes silently useless while every arm stays green.

   ⚠️ AND IT COLLECTS RATHER THAN SHORT-CIRCUITS, because a guard that stops at the
   first bad root cannot be tested per root: my own control could not tell whether
   the LAUNCH check still worked, because the DATA check answered first. A guard
   whose arms cannot be exercised separately has the same defect one level up.

   📌 DATA is the root that mattered in practice. Before any of this existed,
   full-suite runs wrote four real profile records into the operator's store and
   the board served them as agents. The plists were the visible half; the profiles
   were the half nobody saw. */
/* 🔑 THE RUNNER BINARIES BELONG IN THIS LIST, NOT IN A SECOND GUARD (#1359).
   The rows above prove a WRITE lands in the sandbox. These prove what the job
   POINTS AT is the stub: without them this file passed only on a developer
   machine that happens to have Homebrew codex, and its greens were partly a
   statement about that machine. Folded in here because a collecting guard names
   EVERY failing root, and a second short-circuiting guard beside it would
   reintroduce exactly what #1365 removed - arms that cannot be exercised
   separately, because the first failure answers for all of them.

   ⚠️ 'openai', NOT 'codex'. `resolveBin` keys on the PROVIDER name and returns
   `{bin: null}` for anything else, so `resolveBin('codex')` answers null on a
   perfectly well configured machine. My first version did that and refused to
   run - failing CLOSED, which is how the wrong argument was found rather than
   shipped.

   ⚠️ AND THESE TWO ROWS ARE NOT LIKE THE ONES ABOVE, which the shared message
   below cannot say: `store` and `create` resolve their roots at MODULE LOAD, so
   require order matters for them. `resolveBin` reads `process.env` at CALL time,
   so require order cannot break these - the causes are the seam being removed,
   moved below this guard, or overwritten.

   📌 The claude row is a weaker control than the codex row and it is worth
   knowing which: removing AGENT_WORKFORCE_CLAUDE_BIN alone does NOT trip it,
   because `resolveBin('claude')` then falls to `homeDir()/.local/bin/claude` and
   `homeDir()` already honours AGENT_WORKFORCE_HOME, which is pointed inside the
   sandbox above. It fires only when that second seam is gone too. Kept, because
   it still catches the case it is named for, but it is not proof that its own
   variable is doing the work. */
const outsideSandbox = [
  ['AGENT_WORKFORCE_DATA (engine/store.js)', store.ROOT],
  ['AGENT_WORKFORCE_LAUNCH (engine/create.js)', jobfix.jobPath('sandboxprobe')],
  ['AGENT_WORKFORCE_CODEX_BIN (engine/runners.js)', require('./runners').resolveBin('openai').bin],
  ['AGENT_WORKFORCE_CLAUDE_BIN (engine/runners.js)', require('./runners').resolveBin('claude').bin],
  // #3519: the gemini and grok runner binaries, same guard as codex above.
  ['AGENT_WORKFORCE_GEMINI_BIN (engine/runners.js)', require('./runners').resolveBin('gemini').bin],
  ['AGENT_WORKFORCE_GROK_BIN (engine/runners.js)', require('./runners').resolveBin('grok').bin],
  /* 🛑 THE CODEX HOME, AND ITS ABSENCE LET THIS FILE WRITE TO A REAL ONE. Removing
     the AGENT_WORKFORCE_HOME seam did NOT trip this guard: `codexHomeDir()` reads
     that variable at CALL time, and the CLAUDE_BIN row still resolved inside the
     sandbox because it has its own override. Measured with HOME pointed at a
     stand-in: the guard stayed SILENT while ELEVEN `trust_level = "trusted"`
     entries were appended to `<home>/.codex/config.toml`, and one assertion
     noticed afterwards. ⇒ The guard refused AFTER the writes rather than instead
     of them, which is the opposite of what its own contract says.
     ⭐ Asked of `create` rather than inferred from which variables are set: the
     resolution has two env vars and a fallback, and a guard that re-derives that
     is a second derivation of the thing it is guarding. */
  ['AGENT_WORKFORCE_HOME / _CODEX_HOME (engine/create.js codexHomeDir)', create.codexHomeDir()],
].filter(([, resolved]) => !String(resolved).startsWith(SANDBOX));
if (outsideSandbox.length) {
  throw new Error(
    'discover.adopt.test.js refuses to run: these roots resolved OUTSIDE its sandbox, '
    + 'so it would write to the real machine -- '
    + outsideSandbox.map(([name, r]) => `${name} -> ${r}`).join('; ')
    + '. These modules resolve their roots at module load, so set the variables before '
    + 'the first require of them in the process, or run this file on its own.',
  );
}

/* Re-seeded per test: several of these mutate the codex home, and a test that
   depended on a previous one having run is how a suite stops meaning anything. */
test.beforeEach(() => {
  status.setPaneSource(() => '');
  create.setRunner(() => ({ ok: true, stdout: '' }));
  create.setDryRun(false);
  fs.writeFileSync(path.join(SANDBOX, 'home/.codex/version.json'),
    JSON.stringify({ latest_version: '0.150.1', dismissed_version: null }));
});
test.afterEach(() => { create.setRunner(null); status.setPaneSource(null); });
// kosmos#8456: the sandbox this file made, removed when it is done.
test.after(() => { require('../test-support/remove-tree').removeTree(SANDBOX); });

const agentFolder = (name, file, text) => {
  const d = path.join(SANDBOX, 'workers', name);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, file), text);
  return d;
};
const codexState = () => ({
  version: JSON.parse(fs.readFileSync(path.join(SANDBOX, 'home/.codex/version.json'), 'utf8')),
  toml: (() => { try { return fs.readFileSync(path.join(SANDBOX, 'home/.codex/config.toml'), 'utf8'); } catch { return ''; } })(),
});

test('#1159: a discovered Codex agent can be ADOPTED, and gets a codex job', () => {
  const dir = agentFolder('scoutcodex', 'AGENTS.md', '# You are Scout Codex\n');
  const r = discover.connect(dir);
  assert.equal(r.ok, true, `a Codex agent was refused: ${r.because}`);
  /* 🛑 BOTH ASSERTIONS HERE USED TO BE SUBSTRING MATCHES ON THE PLIST, AND BOTH
     WERE SATISFIED BY THE SAME STRING (#1359). `create.js` writes the runner
     LABEL as its own argument -- `runnerLine = isCodex ? '<string>codex</string>'`
     -- so that literal is present for any codex agent whatever binary the job
     points at. The second one's regex `codex<\/string>` has no leading
     `<string>`, so it matched the label just as happily as a real path would.

     ⇒ A PLIST RUNNING THE CLAUDE BINARY WHILE LABELLED `codex` PASSED BOTH, and
     that is exactly the "an adopted Codex agent starts Claude in its own folder"
     defect adoption exists to prevent. Confirmed by mutation: swapping the bin
     argument in `installJob` left the whole suite green.

     ✅ These are two separate facts and they now have two separate assertions,
     read by POSITION out of ProgramArguments rather than by substring. */
  const job = create.readJob('scoutcodex');
  assert.ok(job, 'the adopted agent has no readable launchd job at all');
  /* `claude` is the field name for argument 4, the RUNNER binary slot, whichever
     runner it holds. Named before runners existed. */
  /* The EXACT sandbox path, not a `/codex$` suffix. A suffix match is satisfied
     by ANY file called `codex` anywhere - including this Mac's real
     /opt/homebrew/bin/codex, which is the precise value this file used to
     depend on. Equality is self-contained: it means something even if the
     module-load guard 50 lines up were deleted. */
  assert.equal(job.claude, path.join(SANDBOX, 'bin', 'codex'),
    `the job does not point at the sandboxed codex binary, it points at ${job.claude}`);
  assert.equal(job.runner, 'codex', 'the adopted agent was written as a Claude job');
});

test('#1159 CONTROL: a Claude agent is still adopted as Claude', () => {
  /* Without this the assertion above is satisfied by a change that makes
     EVERYTHING a codex job, which would be a far worse bug. */
  const dir = agentFolder('scoutclaude', 'CLAUDE.md', '# You are Scout Claude\n');
  const r = discover.connect(dir);
  assert.equal(r.ok, true, r.because);
  /* #5432: the runner read from the platform's own job (a plist on macOS, a unit on Linux), so the control runs on
     Linux too, where its positive arms above already run. */
  assert.equal(create.readJob('scoutclaude').runner, 'claude', 'a Claude agent was adopted as a Codex one');
  /* 🛑 AND THE BINARY, WHICH THE LABEL CHECK ABOVE CANNOT SEE. This test's own
     comment says it stops "a change that makes EVERYTHING a codex job" - true of
     the label assertion it was written for, and NOT true of the binary assertion
     added in #1359, which had no negative arm at all. Measured: mutating
     `installJob` so every job takes the codex binary left this test GREEN. It
     was caught elsewhere by accident, because the missing-Claude refusal stops
     firing when `runnerBin` is never `claudeBin`. Incidental capture is not
     coverage. */
  assert.equal(create.readJob('scoutclaude').claude, path.join(SANDBOX, 'bin', 'claude'),
    'a Claude agent’s job does not point at the claude binary');
});

test('#1159: CLAUDE.md wins when a folder has both', () => {
  /* A person with both has a Claude agent that also carries codex notes.
     Starting the runner named after this product is the safer read. */
  const dir = agentFolder('scoutboth', 'CLAUDE.md', '# You are Scout Both\n');
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# You are Scout Both\n');
  const r = discover.connect(dir);
  assert.equal(r.ok, true, r.because);
  assert.equal(create.readJob('scoutboth').runner, 'claude');
});

/* #3519: adopting a Gemini agent. foundGemini already OFFERS a GEMINI.md folder as
   an agent (runner 'gemini'), but connect() read only CLAUDE.md/AGENTS.md, so
   clicking that offered row was refused "no instructions in it" -- the #1159 lie one
   provider over. These pin the fix: GEMINI.md is recognised, the job runs the gemini
   binary, and the profile records provider google (the board reads that back to
   label the card, so an absent provider mislabels a gemini agent as claude). */
test('#3519: a GEMINI.md agent is ADOPTED with a gemini job and a google provider', () => {
  const dir = agentFolder('scoutgemini', 'GEMINI.md', '# You are Scout Gemini\n');
  const r = discover.connect(dir);
  assert.equal(r.ok, true, `a Gemini agent was refused: ${r.because}`);
  const job = create.readJob('scoutgemini');
  assert.ok(job, 'the adopted gemini agent has no readable launchd job at all');
  assert.equal(job.runner, 'gemini', 'the adopted agent was not written as a gemini job');
  assert.equal(job.claude, path.join(SANDBOX, 'bin', 'gemini'),
    `the job does not point at the sandboxed gemini binary, it points at ${job.claude}`);
  assert.equal(store.readProfile('scoutgemini').provider, 'google',
    'the gemini agent was not recorded with provider google, so the board would label it claude');
});

/* #3519: grok shares AGENTS.md with codex, so the folder alone cannot tell them
   apart and connect defaults to codex (the codex adopt test above is the control
   for that default). An explicit provider from the caller resolves the one ambiguous
   case. This pins that a `xai` hint on an AGENTS.md folder adopts grok, not codex. */
test('#3519: an AGENTS.md folder with a provider:xai hint is ADOPTED as grok', () => {
  const dir = agentFolder('scoutgrok', 'AGENTS.md', '# You are Scout Grok\n');
  const r = discover.connect(dir, { provider: 'xai' });
  assert.equal(r.ok, true, `a Grok agent was refused: ${r.because}`);
  const job = create.readJob('scoutgrok');
  assert.ok(job, 'the adopted grok agent has no readable launchd job at all');
  assert.equal(job.runner, 'grok', 'the xai hint did not make it a grok job');
  assert.equal(job.claude, path.join(SANDBOX, 'bin', 'grok'),
    `the job does not point at the sandboxed grok binary, it points at ${job.claude}`);
  assert.equal(store.readProfile('scoutgrok').provider, 'xai',
    'the grok agent was not recorded with provider xai');
});

/* #3939: Muse is on by default on a Mac, so a meta hint on an AGENTS.md folder counts only with Muse Code on this
   computer: without it the hint is ignored (the folder adopts as it would with Muse off), never a Muse agent that
   could not start. CONTROL: with a runnable muse at the pinned path, the same hint makes a muse job. */
test('#3939: a meta hint adopts a Muse agent only when Muse Code is on this computer', { skip: process.platform !== 'darwin' && 'Meta Muse is Mac only' }, () => {
  const wasBin = process.env.AGENT_WORKFORCE_MUSE_BIN;
  const wasMuse = process.env.AGENT_WORKFORCE_MUSE;
  const bin = path.join(SANDBOX, 'musebin', 'muse');
  delete process.env.AGENT_WORKFORCE_MUSE;
  process.env.AGENT_WORKFORCE_MUSE_BIN = bin;   // not there yet
  try {
    const dirA = agentFolder('scoutnomuse', 'AGENTS.md', '# You are Scout No Muse\n');
    const rA = discover.connect(dirA, { provider: 'meta' });
    assert.equal(rA.ok, true, 'without Muse Code the folder was not adopted as it would be with Muse off: ' + rA.because);
    const jobA = create.readJob('scoutnomuse');
    assert.equal(jobA && jobA.runner, 'codex', 'without Muse Code a meta hint still changed the runner (a Muse agent that could not start)');
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const dirB = agentFolder('scoutmuse', 'AGENTS.md', '# You are Scout Muse\n');
    const r = discover.connect(dirB, { provider: 'meta' });
    assert.equal(r.ok, true, 'CONTROL: with Muse Code here the meta hint was refused: ' + r.because);
    assert.equal(create.readJob('scoutmuse').runner, 'muse', 'CONTROL: with Muse Code here the meta hint did not make a muse job');
  } finally {
    if (wasBin === undefined) delete process.env.AGENT_WORKFORCE_MUSE_BIN; else process.env.AGENT_WORKFORCE_MUSE_BIN = wasBin;
    if (wasMuse === undefined) delete process.env.AGENT_WORKFORCE_MUSE; else process.env.AGENT_WORKFORCE_MUSE = wasMuse;
  }
});

/* #3519 CONTROL: the hint is honoured ONLY when it agrees with the brief file on
   disk. A `google` hint on an AGENTS.md folder (gemini boots from GEMINI.md, which
   is absent) must be IGNORED, not obeyed -- a hint can correct codex<->grok but can
   never claim a file the folder does not have. Without this the override would let a
   caller adopt any folder as any runner regardless of what is on disk. */
/* #3568: with the Antigravity flag off, an antigravity hint on an AGENTS.md folder is ignored,
   so connecting a folder can never start an Antigravity agent the flag has not switched on. */
test('#3568: with the flag off, a provider:antigravity hint adopts codex, never antigravity', () => {
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY;
  process.env.AGENT_WORKFORCE_ANTIGRAVITY = '0';
  try {
    const dir = agentFolder('scoutagy', 'AGENTS.md', '# You are Scout Agy\n');
    const r = discover.connect(dir, { provider: 'antigravity' });
    assert.equal(r.ok, true, r.because);
    assert.equal(create.readJob('scoutagy').runner, 'codex', 'an antigravity hint was obeyed with the flag off');
    assert.notEqual(store.readProfile('scoutagy').provider, 'antigravity');
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY; else process.env.AGENT_WORKFORCE_ANTIGRAVITY = was;
  }
});

/* #3568 CONTROL for the test above: with the flag ON the same hint does adopt as antigravity, so
   the flag-off case is refused by the flag and not by a hint that never worked. */
test('#3568: with the flag on, a provider:antigravity hint adopts an AGENTS.md folder as antigravity', () => {
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY;
  const wasBin = process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN;
  const agyBin = path.join(SANDBOX, 'bin-agy', 'agy');
  require('../test-support/runnerstub').writeRunnerStub(path.dirname(agyBin), 'agy');   // kosmos#8378: runnable here
  process.env.AGENT_WORKFORCE_ANTIGRAVITY = '1';
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = agyBin;
  try {
    const dir = agentFolder('scoutagyon', 'AGENTS.md', '# You are Scout Agy On\n');
    const r = discover.connect(dir, { provider: 'antigravity' });
    assert.equal(r.ok, true, r.because);
    assert.equal(create.readJob('scoutagyon').runner, 'antigravity', 'the antigravity hint did not work with the flag on');
    assert.equal(store.readProfile('scoutagyon').provider, 'antigravity');
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY; else process.env.AGENT_WORKFORCE_ANTIGRAVITY = was;
    if (wasBin === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; else process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = wasBin;
  }
});

test('#3519 CONTROL: a provider hint that contradicts the brief file is ignored', () => {
  const dir = agentFolder('scoutbadhint', 'AGENTS.md', '# You are Scout BadHint\n');
  const r = discover.connect(dir, { provider: 'google' });
  assert.equal(r.ok, true, r.because);
  const job = create.readJob('scoutbadhint');
  assert.equal(job.runner, 'codex',
    'a google hint on an AGENTS.md folder was obeyed; it must fall back to the codex file default');
  assert.equal(store.readProfile('scoutbadhint').provider, 'openai',
    'the contradicted hint changed the recorded provider');
});

/* #3519 CONTROL: no hint keeps the historical codex default for AGENTS.md, and it
   records provider openai -- proving the new runnerProvider write did not regress the
   codex path the #1159 codex adopt test above already covers for the job side. */
test('#3519 CONTROL: an AGENTS.md folder with no hint stays codex/openai', () => {
  const dir = agentFolder('scoutnohint', 'AGENTS.md', '# You are Scout NoHint\n');
  const r = discover.connect(dir);
  assert.equal(r.ok, true, r.because);
  assert.equal(create.readJob('scoutnohint').runner, 'codex');
  assert.equal(store.readProfile('scoutnohint').provider, 'openai',
    'the codex provider write regressed');
});

/* #3519 CONTROL: the guard's OTHER dangerous direction. The bad-hint control above pins
   a hint whose file is ABSENT (google on AGENTS.md, no GEMINI.md). This pins a hint whose
   file MISMATCHES: a non-claude provider (xai -> grok, brief AGENTS.md) on a CLAUDE.md
   folder. briefFilename('grok') === 'AGENTS.md' !== 'CLAUDE.md', so the guard must ignore
   the hint and keep the folder claude -- otherwise a hint could start a codex/grok runner
   in a Claude agent's own folder. Without this, the guard's CLAUDE.md arm is unexercised. */
test('#3519 CONTROL: a non-claude provider hint on a CLAUDE.md folder is ignored (stays claude)', () => {
  const dir = agentFolder('scoutclaudehint', 'CLAUDE.md', '# You are Scout ClaudeHint\n');
  const r = discover.connect(dir, { provider: 'xai' });
  assert.equal(r.ok, true, r.because);
  assert.equal(create.readJob('scoutclaudehint').runner, 'claude',
    'a CLAUDE.md folder was hinted into a non-claude runner');
  assert.equal(create.readJob('scoutclaudehint').claude, path.join(SANDBOX, 'bin', 'claude'),
    'the claude folder did not get the claude binary');
  const prof = store.readProfile('scoutclaudehint');
  assert.ok(!prof || !prof.provider,
    'a claude adoption must record NO provider, even with a non-claude hint');
});

test('#1159: an adopted Codex agent gets the same first-run setup as a created one', { skip: skipOnWin32('it checks the answers to the trust and update prompts a Codex pane in tmux stops at; on Windows Codex runs headless turns under the supervisor, which show neither prompt') }, () => {
  /* 🛑 Otherwise it meets an update prompt that nothing will answer, and the board reads the pane as `unknown`
     (#1315). Its trust prompt is answered by the supervisor's write into its private home (kosmos#9419, below). */
  const dir = agentFolder('scoutsetup', 'AGENTS.md', '# You are Scout Setup\n');
  discover.connect(dir);
  const v = codexState().version;
  assert.equal(v.dismissed_version, '0.150.1', 'the adopted agent will stop at the update prompt');
  /* 🛑 WHICH FOLDER, NOT MERELY THAT SOMETHING WAS TRUSTED. This asserted the
     substring `trust_level = "trusted"` under a message promising the agent
     will not stop at the trust prompt - and that substring is satisfied by ANY
     trusted entry, including one for a different agent's folder or a stale one
     left by an earlier test in the shared sandbox.

     ⭐ That is this branch's own thesis one assertion over: the plist assertions
     were satisfied by the runner LABEL and could not see the BINARY; this one
     was satisfied by the trust MARKER and could not see the FOLDER. Found by
     reading the assertion against what its message claims, before any mutation.

     ⇒ Anchored on the section header for THIS agent's worker directory, which
     is the fact the message is about.

     kosmos#9419: and that header must now be ABSENT from the person's ~/.codex. On a Mac every Kosmos Codex agent
     boots a private home (#4592) whose folder trust the supervisor writes at launch (pinned by
     supervisor.codexhook-5812.test.js, "a codex launch installs the hook and its trust record in the private home"),
     so an entry in the person's file never kept the agent off the trust prompt; it only added a line to their own
     Codex setup. (This test is Mac-only: see its skip.) */
  const trusted = codexState().toml;
  const folder = require('./trust').canonicalOnDisk(create.workerDir('scoutsetup'));
  assert.ok(!trusted.includes(`[projects."${folder}"]`),
    `kosmos#9419: adopting wrote this agent's trust into the person's own ~/.codex (${folder})`);
  /* THE CONTROL that the read above can see an entry at all: the same file, read the same way, finds one written
     there by hand (as an earlier Kosmos did), so an empty answer is not a blind instrument. */
  const cfg = path.join(SANDBOX, 'home/.codex/config.toml');
  const prior = fs.existsSync(cfg) ? fs.readFileSync(cfg) : null;
  fs.appendFileSync(cfg, `[projects."${folder}"]\ntrust_level = "trusted"\n`);
  try {
    assert.ok(codexState().toml.includes(`[projects."${folder}"]`), 'CONTROL: the read cannot see an entry it should');
  } finally { if (prior === null) fs.rmSync(cfg, { force: true }); else fs.writeFileSync(cfg, prior); }
});

test('#1159: a folder with NEITHER file is still refused', () => {
  /* The refusal is real and must survive: an empty folder is not an agent. */
  const dir = path.join(SANDBOX, 'workers', 'nothinghere');
  fs.mkdirSync(dir, { recursive: true });
  const r = discover.connect(dir);
  assert.equal(r.ok, false);
  assert.match(r.because, /no instructions in it/);
});

test('#1159: a Codex agent is adopted on a machine with NO Claude installed', () => {
  /* 🛑 THIS IS JOSH'S 2x2 CELL, "OpenAI + pre-existing agents", on the machine
     that cell describes: somebody who runs Codex and has never installed Claude.

     `installJob` checked `claudeBin` unconditionally, so adopting a Codex agent
     was refused there with a message about a program that agent does not use.

     ⚠️ AND THE REST OF THIS FILE CANNOT SEE IT, which is why this test exists
     separately: the shared sandbox ships a working `claude` stub, so a
     perturbation reverting the binary check to `claudeBin` stayed GREEN. Found
     by perturbation, and the fix was a test that removes the stub. */
  const prev = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'bin', 'no-claude-here');
  try {
    const dir = agentFolder('scoutnoclaude', 'AGENTS.md', '# You are Scout NoClaude\n');
    const r = discover.connect(dir);
    assert.equal(r.ok, true,
      `a Codex agent was refused on a machine with no Claude: ${r.because}`);
    /* By position, for the same reason as the adopt test above: the label is
       present whatever binary the job holds, and on a machine with no Claude
       the binary is the whole point of the test. */
    const job = create.readJob('scoutnoclaude');
    assert.ok(job, 'no readable job was written');
    assert.equal(job.claude, path.join(SANDBOX, 'bin', 'codex'),
      `on a machine with no Claude the job points at ${job.claude}`);
    assert.equal(job.runner, 'codex');
  } finally { process.env.AGENT_WORKFORCE_CLAUDE_BIN = prev; }
});

test('#1159 CONTROL: a CLAUDE agent is still refused when Claude is missing', () => {
  /* The claude check must survive for the runner that needs it, or the fix above
     has simply removed a real guard. */
  const prev = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'bin', 'no-claude-here');
  try {
    const dir = agentFolder('scoutneedsclaude', 'CLAUDE.md', '# You are Scout NeedsClaude\n');
    const r = discover.connect(dir);
    assert.equal(r.ok, false, 'a Claude agent was adopted with no Claude on the machine');
    /* 🛑 AND THE ROLLBACK, WHICH NOTHING ASSERTED. This is the only test in the
       repo that reaches a FAILED `installJob`, and it checked `ok === false` and
       stopped. Deleting the `store.writeProfile` rollback in `discover.js`
       passed all 2806 tests while leaving a profile that claims an agent lives
       in that folder - the exact state the rollback's own comment says it
       exists to prevent. */
    const left = store.readProfile('scoutneedsclaude');
    assert.ok(!left || !left.dir,
      'a refused adoption left a profile behind claiming the agent was adopted');
  } finally { process.env.AGENT_WORKFORCE_CLAUDE_BIN = prev; }
});

test('#1159 CONTROL: a CODEX agent is refused when Codex is missing, and nothing is written', () => {
  /* 🛑 THE MIRROR OF THE TEST ABOVE, AND IT DID NOT EXIST. Measured: adding
     `runner !== 'codex'` to `installJob`'s existence gate left the FULL suite
     green - 2806 pass - while writing a launchd job pointing at a binary that
     is not there.

     ⚠️ That is not a cosmetic gap. `bin/agent-supervisor.sh` describes the
     outcome: KeepAlive respawns the job every thirty seconds forever, and the
     board shows the agent down with nothing saying why. On Josh's "OpenAI,
     pre-existing agents" machine - the cell this whole adoption path exists
     for - that is what a missing codex would have produced.

     ⭐ This is testable in this file for the first time BECAUSE this branch
     added the AGENT_WORKFORCE_CODEX_BIN seam. The claude-side control has been
     here since #1159 with no codex counterpart; the audit that added the seam
     should have added the mirror, and did not. */
  const prev = process.env.AGENT_WORKFORCE_CODEX_BIN;
  process.env.AGENT_WORKFORCE_CODEX_BIN = path.join(SANDBOX, 'bin', 'no-codex-here');
  try {
    const dir = agentFolder('scoutneedscodex', 'AGENTS.md', '# You are Scout NeedsCodex\n');
    const r = discover.connect(dir);
    assert.equal(r.ok, false, 'a Codex agent was adopted with no Codex on the machine');
    assert.equal(fs.existsSync(jobfix.jobPath('scoutneedscodex')), false,
      'a job was written pointing at a binary that is not there, so launchd would respawn it forever');
    const left = store.readProfile('scoutneedscodex');
    assert.ok(!left || !left.dir, 'a refused codex adoption left a profile behind');
  } finally { process.env.AGENT_WORKFORCE_CODEX_BIN = prev; }
});

test('#1159: adoption records the PROVIDER, not only the job', () => {
  /* 🛑 #1347 made adoption write a codex JOB and left the profile silent.
     `server.js` derives a card's runner from `profile.provider` whenever the
     pane is not the source, so a stopped adopted Codex agent read as `claude`.

     ⚠️ NOT COSMETIC. `chat.js` pauses before Enter only for a codex card (#571),
     because codex swallows an Enter that rides the paste burst. A codex agent
     labelled claude gets a message that sits in its composer unsent -- which
     looks exactly like an agent ignoring you. */
  const store = require('./store');
  const dir = agentFolder('provcodex', 'AGENTS.md', '# You are Prov Codex\n');
  assert.equal(discover.connect(dir).ok, true);
  assert.equal((store.readProfile('provcodex') || {}).provider, 'openai',
    'the board will call this adopted Codex agent a Claude one');
});

test('#1159 CONTROL: adopting a Claude agent does NOT stamp a provider', () => {
  /* Without this, the assertion above is satisfied by stamping openai on
     everything, which would mislabel every adopted Claude agent. An absent
     provider is what "claude" has always meant here, and #1332's own comment
     says an absent key must keep meaning what it already means. */
  const store = require('./store');
  const dir = agentFolder('provclaude', 'CLAUDE.md', '# You are Prov Claude\n');
  assert.equal(discover.connect(dir).ok, true);
  assert.equal((store.readProfile('provclaude') || {}).provider, undefined,
    'an adopted Claude agent was stamped with a provider it does not have');
});

/**
 * #1349: an IMPORTED agent joined nothing, so a person whose first agents are
 * imported landed on an empty Projects tab - the first screen after the thing
 * that just worked.
 *
 * 🛑 THE ORDERING IS THE WHOLE FIX, and it is #732. `installJob` STARTS the agent.
 * A project joined afterwards reaches its instructions through the later sync,
 * seconds after the session is up, so it is born reading "Kosmos put it on
 * Getting started. Restart it so it knows." I fixed that for CREATION on
 * 2026-08-24 and would have reintroduced it here.
 */
const projectsMod = require('./projects');

/* The instructions file as it stood when the agent was started. On a Mac and on Linux the start goes through
   create.setRunner (launchctl, systemctl), so the file is read at the first call that runner gets. kosmos#8456: on
   Windows the start is the agent's Scheduled Task being run, so the file is read when the stand-in Task Scheduler
   (test-support/jobfixture) is asked to /Run it; create's runner does not read there, so nothing else can be taken
   for the start. `.text` stays null until the start happens; `.stop()` ends the watch. `.runs` counts the /Run calls
   on Windows (kosmos#8456), where a second start is not otherwise seen: Task Scheduler ignores a /Run on a
   task that is running. The arms assert exactly one, deliberately: a double start is the regression they guard. */
function startWatch(file) {
  const seen = { text: null, stop: null, runs: 0 };
  const read = () => {
    if (seen.text === null) {
      try { seen.text = fs.readFileSync(file, 'utf8'); } catch { seen.text = ''; }
    }
  };
  create.setRunner(() => {
    if (process.platform !== 'win32') read();
    return { ok: true, stdout: '' };
  });
  const unwatch = jobfix.watchScheduler((a) => { if (process.platform === 'win32' && a[0] === '/Run') { seen.runs += 1; read(); } });
  // And the started task is not left marked running for the next test.
  seen.stop = () => { unwatch(); jobfix.resetScheduler(); };
  return seen;
}

test('#1349: an imported agent gets the project block, BEFORE it is started', () => {
  /* 🔑 THE ORDERING IS PROVEN, NOT ASSERTED. The injected runner is what
     `installJob` calls to start the agent, so reading the instructions file from
     INSIDE it captures their state at the moment of start. If the block is
     already there, the write preceded the start. An assertion after `connect`
     returns could not tell the two apart. */
  const proj = projectsMod.create({
    name: 'Getting started', agents: [], roster: [],
    description: 'seeded by the test', made: { via: 'kosmos' },
  });
  const dir = agentFolder('impcodex', 'AGENTS.md', '# You are Imp Codex\n');
  const watched = startWatch(path.join(dir, 'AGENTS.md'));
  let r;
  try { r = discover.connect(dir, { projects: [proj.id] }); } finally { watched.stop(); }
  const atStart = watched.text;
  assert.equal(r.ok, true, r.because);
  assert.ok(atStart !== null, 'the runner never ran, so this proves nothing about ordering');
  if (process.platform === 'win32') assert.equal(watched.runs, 1, 'the agent was started more than once');
  assert.match(atStart, /kosmos:projects:start/,
    'the agent was STARTED before its project block was written: it will be born telling '
    + 'the person to restart it (#732)');
});

test('#1349 CONTROL: no projects means no block, and no crash', () => {
  /* Without this, the assertion above is satisfied by a change that splices a
     block unconditionally, which would put an empty connections block into the
     instructions of every imported agent. */
  const dir = agentFolder('impplain', 'AGENTS.md', '# You are Imp Plain\n');
  const r = discover.connect(dir, {});
  assert.equal(r.ok, true, r.because);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), /kosmos:projects:start/,
    'an agent joining nothing was given a connections block anyway');
});

test('#1349 CONTROL: an unknown project id is ignored, not fatal', () => {
  /* Non-gating, the same rule creation keeps: an unreadable or stale projects
     file must not cost somebody their agent. */
  const dir = agentFolder('impghost', 'AGENTS.md', '# You are Imp Ghost\n');
  const r = discover.connect(dir, { projects: ['no-such-project-id'] });
  assert.equal(r.ok, true, `a stale project id cost the person their agent: ${r.because}`);
});

test('#1349: a CLAUDE agent gets the same treatment', () => {
  /* The block goes in whichever instructions file the folder actually has -
     importing is not a Codex-only path. */
  const proj = projectsMod.create({
    name: 'Second Home', agents: [], roster: [],
    description: 'seeded by the test', made: { via: 'kosmos' },
  });
  const dir = agentFolder('impclaude', 'CLAUDE.md', '# You are Imp Claude\n');
  assert.equal(discover.connect(dir, { projects: [proj.id] }).ok, true);
  assert.match(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), /kosmos:projects:start/,
    'a Claude agent was imported without its project block');
});

test('#1349: an instructions file already at the ceiling is left alone', () => {
  /* 🔑 The ceiling exists so Kosmos cannot hand an agent a file too big to read.
     Adoption must respect it the same way creation does - and a perturbation that
     removed the check SURVIVED until this test existed, because nothing else here
     uses a file anywhere near the limit. */
  const { MAX_BYTES } = require('./instructions');
  const proj = projectsMod.create({
    name: 'Ceiling Home', agents: [], roster: [],
    description: 'seeded by the test', made: { via: 'kosmos' },
  });
  const big = `# You are Imp Big\n\n${'x'.repeat(MAX_BYTES)}\n`;
  const dir = agentFolder('impbig', 'AGENTS.md', big);
  const r = discover.connect(dir, { projects: [proj.id] });
  assert.equal(r.ok, true, `an oversized file cost the person their agent: ${r.because}`);
  const after = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.equal(after, big, 'the block was spliced into a file already at the ceiling');
});

/**
 * #1363: an imported agent was never told the rules or how to reach the connectors.
 *
 * **Josh, 2026-08-28 12:09 CDT, watching the import path work on a wiped machine:**
 * > *"It would be helpful if we added to their file all the rules we've made up for
 * > them working. More important than that is adding the information so they know
 * > how to connect to the connectors that we have in settings."*
 *
 * MEASURED ASYMMETRY: `create.js` composes both before an agent is born;
 * `discover.js` mentioned `defaults` ZERO times.
 */
test('#1363: an imported agent is born with the rules and the connector words', () => {
  const dir = agentFolder('rulesimp', 'AGENTS.md', '# You are Rules Imp\n');
  const watched = startWatch(path.join(dir, 'AGENTS.md'));
  let r;
  try { r = discover.connect(dir, {}); } finally { watched.stop(); }
  const atStart = watched.text;
  assert.equal(r.ok, true, r.because);
  assert.ok(atStart !== null, 'the runner never ran, so this proves nothing about ordering');
  if (process.platform === 'win32') assert.equal(watched.runs, 1, 'the agent was started more than once');

  /* 🔑 READ AT THE MOMENT OF START, not after connect returned. Rules that arrive
     afterwards are rules the agent was not born with, which is the #732 shape. */
  const { block } = require('./defaults');
  const marker = block().split('\n').find((l) => l.startsWith('## ')) || '## How you work';
  assert.ok(atStart.includes(marker),
    'the agent was STARTED before it was given the rules');
  const conn = require('./connections');
  assert.ok(atStart.includes(conn.START),
    'the agent was STARTED before it was told how to reach the connectors');
});

test('#1363: the person\'s own words are still there, above ours', () => {
  /* The seam has to stay visible: we append under our own headings, we do not
     rewrite what they wrote. */
  const dir = agentFolder('seamimp', 'AGENTS.md', '# You are Seam Imp\n\nMy own instructions.\n');
  assert.equal(discover.connect(dir, {}).ok, true);
  const after = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.match(after, /^# You are Seam Imp/, 'their file no longer starts with their words');
  assert.match(after, /My own instructions\./, 'their content was lost');
});

test('#1363 CONTROL: importing twice does not duplicate the blocks', () => {
  /* `appendTo` refuses to add itself twice and the splice replaces in place. A
     re-import that doubled every rule would be worse than the gap this closes. */
  const conn = require('./connections');
  const dir = agentFolder('twiceimp', 'AGENTS.md', '# You are Twice Imp\n');
  discover.connect(dir, {});
  const once = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  const countOnce = once.split(conn.START).length - 1;
  /* Re-run the compose path directly: a second connect() is refused by name, and
     what matters is that composing again is idempotent. */
  const again = require('./defaults').appendTo(once);
  assert.equal(again, once, 'the rules were appended a second time');
  assert.equal(countOnce, 1, `the connections block appears ${countOnce} times after one import`);
});

/**
 * #1401: a FAILED Codex adoption left `provider: 'openai'` on the profile.
 *
 * 🛑 The provider is stamped BEFORE the job is written, and the rollback listed
 * only two keys. `writeProfile` is a MERGE (`{ ...had, ...patch }`,
 * engine/store.js:180), so **a merge cannot clear a key by omitting it** and the
 * stamp survived. Measured before the fix: the profile read
 * `provider: "openai"` with a null dir and a null displayName.
 *
 * ⇒ `server.js` derives a card's runner from `profile.provider`, so a REFUSED
 * adoption could leave the board describing an agent that was never adopted, has
 * no job, and will never start, as an OpenAI one.
 */
test('#1401: a refused adoption leaves no provider behind', () => {
  const store = require('./store');
  /* Refused for a reason that fires AFTER the stamp and before success: no
     runner binary on this machine. The point is a failure late enough to have
     stamped, which is the only shape that can leave residue. */
  const prev = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = path.join(SANDBOX, 'bin', 'no-such-binary');
  const prevCodex = process.env.AGENT_WORKFORCE_CODEX_BIN;
  process.env.AGENT_WORKFORCE_CODEX_BIN = path.join(SANDBOX, 'bin', 'no-such-codex');
  try {
    const dir = agentFolder('refusedcodex', 'AGENTS.md', '# You are Refused Codex\n');
    const r = discover.connect(dir);
    assert.equal(r.ok, false, 'the adoption succeeded, so this test proves nothing about rollback');
    const p = store.readProfile('refusedcodex') || {};
    assert.ok(!p.provider,
      `a refused adoption left provider=${JSON.stringify(p.provider)}: the board will call it an OpenAI agent`);
  } finally {
    if (prev === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
    else process.env.AGENT_WORKFORCE_CLAUDE_BIN = prev;
    if (prevCodex === undefined) delete process.env.AGENT_WORKFORCE_CODEX_BIN;
    else process.env.AGENT_WORKFORCE_CODEX_BIN = prevCodex;
  }
});

test('#1401 CONTROL: a SUCCESSFUL adoption still records the provider', () => {
  /* Without this the fix is satisfied by never stamping at all, which would undo
     #1351 and put the board back to calling adopted Codex agents Claude ones. */
  const store = require('./store');
  const dir = agentFolder('keptcodex', 'AGENTS.md', '# You are Kept Codex\n');
  assert.equal(discover.connect(dir).ok, true);
  assert.equal((store.readProfile('keptcodex') || {}).provider, 'openai',
    'the successful path stopped recording the provider');
});

test('#1401: a pre-existing provider is RESTORED, not blanked', () => {
  /* 🔑 THE ARM THAT PROVED MY COMMENT. A perturbation replacing
     `before.provider || null` with a flat `null` SURVIVED, because every other
     test here starts from a profile with no provider - so "restored" and
     "blanked" were indistinguishable.

     The reachable shape: an agent that was adopted before (so its profile carries
     a provider) whose job was later removed by hand. A re-adoption that FAILS
     must not strip the provider its earlier, successful adoption recorded. */
  const store = require('./store');
  const dir = agentFolder('readoptcodex', 'AGENTS.md', '# You are Readopt Codex\n');
  store.writeProfile('readoptcodex', { provider: 'openai', displayName: 'Readopt Codex' });

  const prev = process.env.AGENT_WORKFORCE_CODEX_BIN;
  process.env.AGENT_WORKFORCE_CODEX_BIN = path.join(SANDBOX, 'bin', 'no-such-codex');
  try {
    const r = discover.connect(dir);
    assert.equal(r.ok, false, 'the adoption succeeded, so this proves nothing about rollback');
    assert.equal((store.readProfile('readoptcodex') || {}).provider, 'openai',
      'a failed re-adoption ERASED the provider its earlier successful adoption had recorded');
  } finally {
    if (prev === undefined) delete process.env.AGENT_WORKFORCE_CODEX_BIN;
    else process.env.AGENT_WORKFORCE_CODEX_BIN = prev;
  }
});

test('#5534: a company policy that does not allow a folder\'s provider refuses connecting it, before anything is written', () => {
  const orgpolicy = require('./orgpolicy');
  fs.mkdirSync(path.dirname(orgpolicy.APPLIED()), { recursive: true });
  fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 1, applied_at: 1,
    policy: { providers_allowed: ['anthropic'], models_allowed: null } }));
  try {
    const dir = agentFolder('policycodex', 'AGENTS.md', '# You are Policy Codex\n');
    const r = discover.connect(dir);
    assert.equal(r.ok, false, 'a Codex folder was connected under a policy that allows only anthropic');
    assert.match(String(r.because), /policy does not allow OpenAI \(ChatGPT\) for new agents/);
    assert.equal(create.hasJob('policycodex'), false, 'a refused connect installed a job');
    assert.equal((store.readProfile('policycodex') || {}).dir, undefined, 'a refused connect wrote a profile');
    const ok = discover.connect(agentFolder('policyclaude', 'CLAUDE.md', '# You are Policy Claude\n'));
    assert.equal(ok.ok, true, 'CONTROL: an allowed provider connects: ' + ok.because);
  } finally {
    fs.rmSync(orgpolicy.APPLIED(), { force: true });
  }
});
