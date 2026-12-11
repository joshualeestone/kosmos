'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #2811: what `setProvider` actually writes, ENUMERATED BY MEASUREMENT rather
 * than by anybody's reading of the function.
 *
 * 🛑 THE HISTORY, BECAUSE THE COUNT HAS BEEN WRONG THREE TIMES AND EACH VERSION
 * WAS WRITTEN BY SOMEONE LOOKING STRAIGHT AT THE CODE:
 *   "one"   - `setProvider`'s own header (8fe044b8, 2026-08-24): "a plist rewrite
 *             through the one writer (`plistFor`) and nothing else: no record is
 *             copied, moved, or stamped". The `store.writeProfile` call it denies
 *             landed in that SAME COMMIT. It was never true.
 *   "three" - my round-23 correction, which enumerated the two statements a
 *             reviewer had pointed at and inferred the set was closed.
 *   "four"  - measured: the trust write (`trustCodexFolder`, create.js) appends
 *             `[projects."<workerDir>"] trust_level = "trusted"` to
 *             `<codexHome>/config.toml`, and it is the FIRST to execute.
 *
 * ⭐ AND THE PROPERTY I ASSERTED ALONGSIDE "three" WAS FALSE IN THREE WAYS, of
 * which a reviewer caught one. I wrote "everything that moved stayed INSIDE
 * workerDir(name)". Measured, the plist and the profile are outside it as well,
 * and always were. A sentence about a directory, written while looking at the one
 * write that happens to be in it.
 *
 * ⇒ SO THIS FILE DOES NOT COUNT WRITES. It snapshots every path under the
 * sandbox and hashes it, runs `setProvider`, and asserts the EXACT SET of paths
 * that changed. A fifth write added later cannot pass: it reds here, naming the
 * path. That is the only form of this claim nobody can restate wrongly, because
 * nobody restates it at all - the machine enumerates it each run.
 *
 *   node --test engine/create.setprovider-writes-2811.test.js
 */

const test = require('node:test');
const jobfix = require('../test-support/jobfixture');   // #5432: the agent's job as this platform writes it (plist / systemd unit)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const nodePath = require('node:path');
/* kosmos#8378, kosmos#9269: the two best-effort arms make a write fail by taking a FOLDER's POSIX write permission away
   (chmod 0500). Windows keeps no such permission (chmod sets only a read-only flag, which a folder ignores), so there the
   same EACCES is forced through the fs calls instead: every call that would add, remove or rename an entry DIRECTLY in
   that folder (what 0500 refuses), and nothing else, so an existing file in it can still be read and rewritten in place.
   The calls these arms reach are fs.renameSync (the brief) and fs.openSync(tmp, 'wx') (securewrite's temp for the
   profile). KOSMOS_TEST_CHMOD_STUB=1 runs the stub arm on a Mac or Linux. */
const CHMOD_VIA_STUB = process.platform === 'win32' || process.env.KOSMOS_TEST_CHMOD_STUB === '1';
function denyFolderWrites(dir) {
  const d = nodePath.resolve(dir);
  const inDir = (p) => typeof p === 'string' && nodePath.dirname(nodePath.resolve(p)) === d;
  const isNew = (p) => inDir(p) && !fs.existsSync(p);
  const creates = (flags) => (typeof flags === 'string' ? /[wa]/.test(flags) : typeof flags === 'number' && (flags & fs.constants.O_CREAT) !== 0);
  const eacces = (syscall, p) => Object.assign(new Error(`EACCES: permission denied, ${syscall} '${p}'`), { code: 'EACCES', syscall, path: p });
  const rules = {
    renameSync: (a, b) => (inDir(a) || inDir(b) ? ['rename', a] : null),
    unlinkSync: (p) => (inDir(p) ? ['unlink', p] : null),
    rmSync: (p) => (inDir(p) && fs.existsSync(p) ? ['rm', p] : null),
    rmdirSync: (p) => (inDir(p) ? ['rmdir', p] : null),
    mkdirSync: (p) => (isNew(p) ? ['mkdir', p] : null),
    symlinkSync: (t, p) => (inDir(p) ? ['symlink', p] : null),
    linkSync: (a, p) => (inDir(p) ? ['link', p] : null),
    copyFileSync: (a, p) => (isNew(p) ? ['copyfile', p] : null),
    openSync: (p, flags) => (isNew(p) && creates(flags) ? ['open', p] : null),
    writeFileSync: (p, data, o) => (isNew(p) && creates((o && typeof o === 'object' ? o.flag : null) || 'w') ? ['open', p] : null),
    appendFileSync: (p) => (isNew(p) ? ['open', p] : null),
  };
  const real = {};
  for (const name of Object.keys(rules)) {
    real[name] = fs[name];
    fs[name] = function (...args) {
      const hit = rules[name](...args);
      if (hit) throw eacces(hit[0], hit[1]);
      return real[name].apply(this, args);
    };
  }
  return () => { for (const name of Object.keys(real)) fs[name] = real[name]; };
}

/* Sealed BEFORE ./create is required, and BOTH codex roots deleted, for the
   reasons create.switch-account-1373.test.js documents at length: an ambient
   CODEX_HOME walks straight through a sandbox that seals only the other two.
   🔑 HERE IT FAILS LOUD RATHER THAN GREEN, which is the same thing
   create.switch-account-1373.test.js says about its own seal. MEASURED, with the
   seal removed and an external signed-in CODEX_HOME: the trust entry really does
   land outside the sandbox, AND this file REDS, naming the missing path, because
   the expected list is built from the fixed SIGNIN constant so a trust write that
   goes elsewhere always subtracts an expected element.
   🛑 "THE ASSERTION WOULD PASS WHILE MISSING IT" IS WHAT THIS SAID, and it is
   backwards. It described the PREVIOUS version of this file, which asserted
   nothing about the trust write at all - so the justification outlived the thing
   it justified by exactly one rewrite, mine. ⭐ When you replace a mechanism,
   re-derive its rationale instead of carrying it across: a rationale reads as
   checked because it was, once. */
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'setprovider-writes-2811-'));
const HOME = nodePath.join(SANDBOX, 'home');
const BIN = nodePath.join(SANDBOX, 'bin');
for (const d of [HOME, BIN, nodePath.join(SANDBOX, 'data'), nodePath.join(SANDBOX, 'workers'), nodePath.join(SANDBOX, 'launch')]) {
  fs.mkdirSync(d, { recursive: true });
}
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
// #5432: on Linux the agent's job is a systemd user unit, kept in this sandbox too (a sandboxed board without it refuses
// every systemd call, so a create ends partial on a Linux runner). macOS and Windows never read it.
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = require('node:path').join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
delete process.env.AGENT_WORKFORCE_CODEX_HOME;
delete process.env.CODEX_HOME;

const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const CODEX_BIN = nodePath.join(BIN, 'codex');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
// kosmos#8378: stubs this platform counts as runnable (on Windows a .cmd beside each; test-support/runnerstub.js)
for (const b of [CLAUDE_BIN, CODEX_BIN, TMUX_BIN]) require('../test-support/runnerstub').writeRunnerStub(BIN, nodePath.basename(b));
const BINS = { claudeBin: CLAUDE_BIN, codexBin: CODEX_BIN, tmuxBin: TMUX_BIN };

/* One real OpenAI sign-in, so the switch has an account to land on. */
const SIGNIN = nodePath.join(HOME, '.codex');
/* kosmos#9419: only on Windows does the switch still add the folder trust to the person's own ~/.codex
   (create.js personCodexTrustNeeded: there codex runs in the account home itself). Elsewhere the agent boots a private
   home whose trust the supervisor writes, and the person's file is never touched. */
const PERSON_TRUST = process.platform === 'win32';
fs.mkdirSync(SIGNIN, { recursive: true });
fs.writeFileSync(nodePath.join(SIGNIN, 'auth.json'),
  JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtesttesttest2811' }), 'utf8');

const create = require('./create');
const store = require('./store');

/* Seeded DIRECTLY rather than through `createAgent`, which calls the REAL
   /bin/launchctl and loads live services on the developer's Mac. Same seam as
   create.switch-account-1373.test.js, and for the same measured reason. */
function born(name) {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name),
    jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, null, null, 'claude'), 'utf8');
  store.writeProfile(name, { provider: 'anthropic' });
  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), '# brief\n', 'utf8');
  return name;
}

/* 🛑 BUILT FROM THE PUBLIC GETTER, because `store.profilePath` is DELIBERATELY
   not exported and store.js says why at length: a path helper whose only
   justification is symmetry is one somebody eventually uses for the deletion that
   feature exists not to do. `PROFILES` is a getter answering the CURRENT
   environment (not a string frozen at require time, which this branch measured
   and got wrong once), so it resolves inside the sandbox sealed above. */
const PROFILE_FILE = (name) => nodePath.join(store.PROFILES, store.safeKey(name) + '.json');

/** Every file under the sandbox, by content hash. Directories are not listed:
    a directory created on the way to a file is not an independent write. */
function snapshot(dir, acc = new Map()) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = nodePath.join(dir, e.name);
    if (e.isDirectory()) snapshot(f, acc);
    else acc.set(f, crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'));
  }
  return acc;
}

/** created / modified / deleted, as `<VERB> <path-relative-to-sandbox>` lines. */
function changesBetween(before, after, root) {
  const out = [];
  for (const f of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(f);
    const a = after.get(f);
    if (b === a) continue;
    out.push(`${b === undefined ? 'CREATED' : a === undefined ? 'DELETED' : 'MODIFIED'} ${f.slice(root.length)}`);
  }
  return out.sort();
}

test('#2811: the EXACT SET of paths setProvider writes, enumerated by measurement', () => {
  const name = born('setprov-2811-set');
  const dir = create.workerDir(name);
  const rel = (p) => p.slice(SANDBOX.length);

  /* THE FIXTURE'S OWN CONTROLS: the PRE state of each thing asserted below, so a
     setProvider that did nothing would red rather than pass. */
  assert.equal(store.readProfile(name).provider, 'anthropic', 'CONTROL: the profile starts anthropic');
  assert.equal(create.readJob(name).runner, 'claude', 'CONTROL: the launch job starts on claude');
  assert.equal(fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), true, 'CONTROL: the brief starts as CLAUDE.md');
  assert.equal(fs.existsSync(nodePath.join(SIGNIN, 'config.toml')), false, 'CONTROL: no trust entry exists yet');

  const before = snapshot(SANDBOX);
  const sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN });
  assert.equal(sw.outcome, create.OUTCOME.CREATED, sw.because);
  const changed = changesBetween(before, snapshot(SANDBOX), SANDBOX);

  /* 🛑 THE WHOLE POINT OF THIS FILE. Not "at least these" and not a count: the
     EXACT set. A fifth write cannot slip past a reader here, because no reader is
     involved - a new path appears in `changed` and this assertion names it. */
  assert.deepEqual(changed, [
    ...(PERSON_TRUST ? [`CREATED ${rel(nodePath.join(SIGNIN, 'config.toml'))}`] : []),
    `CREATED ${rel(nodePath.join(dir, 'AGENTS.md'))}`,
    `DELETED ${rel(nodePath.join(dir, 'CLAUDE.md'))}`,
    `MODIFIED ${rel(jobfix.jobPath(name))}`,
    `MODIFIED ${rel(PROFILE_FILE(name))}`,
  ].sort(), 'setProvider wrote a different set of paths than this test documents');

  /* And what each one MEANS, so the set above is a contract rather than a list of
     filenames somebody can update to match a regression. */
  /* 🔑 FIRST, AND THE ORDER IS THE POINT. A mutant that leaves the plist at the
     same path but unreadable (an empty runner bin, say) makes `readJob` return
     null. Below the `.runner` read this assertion is unreachable - that read
     throws a TypeError first and the arm dies with a stack trace instead of a
     sentence. MEASURED: it did exactly that until this line moved up here. An
     assertion shielded by a crash is not a guard, it is a comment. */
  assert.ok(create.readJob(name),
    'the launch job is no longer readable under the ORIGINAL name, so a name-keyed lookup no longer resolves');
  assert.equal(create.readJob(name).runner, 'codex', 'the plist now names codex');
  assert.equal(fs.existsSync(nodePath.join(dir, 'AGENTS.md')), true, 'the brief was renamed to AGENTS.md');
  assert.equal(fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), false, 'the old CLAUDE.md is gone');
  assert.equal(store.readProfile(name).provider, 'openai', 'the profile provider was stamped');
  if (PERSON_TRUST) {
    assert.match(fs.readFileSync(nodePath.join(SIGNIN, 'config.toml'), 'utf8'), /trust_level\s*=\s*"trusted"/,
      'the trust entry was written, so the OpenAI runner may work in the folder');
  } else {
    assert.equal(fs.existsSync(nodePath.join(SIGNIN, 'config.toml')), false,
      "kosmos#9419: the switch wrote into the person's own ~/.codex, which the agent never boots");
  }

  /* ⇒ AND THE PROPERTY THE OLD FALSE PREMISE WAS STANDING IN FOR, stated so it is
     true. It is NOT "everything stays inside workerDir": THREE of the five paths
     above are outside it, and the plist and profile always were. What actually
     holds, and what a workdir-keyed Claude transcript lookup depends on, is that
     the worker directory is not MOVED and the agent's NAME does not change -- so
     every lookup keyed on either resolves the same directory afterwards, which is
     why #2811's stale-model guard is necessary rather than moot. */
  /* 📌 THREE OF THE FIVE PATHS ABOVE ARE OUTSIDE `dir`, and that is recorded here
     as a COMMENT rather than an assertion on purpose. The deepEqual already pins
     the exact set, so any count derived from it cannot fail independently: an
     `assert.equal(outside.length, 3)` here would be decoration wearing the
     costume of a guard. This file's whole point is that the enumeration is
     measured, and a restatement of a measured thing is the failure mode again.
     📌 "What replaces them can fail" below was true but underspecified, and a
     reviewer read it as a claim that the line detects a directory move. Each
     replacement now names the ONE perturbation that reds it.

     ⚠️ I wrote that vacuous count, and a worse one beside it, in the same session
     that removed two others: `assert.equal(create.readJob(name).name || name,
     name, 'the agent name is unchanged')`. `readJob` returns NO `name` key
     (claude, tmux, model, configDir, runner), so it read `undefined || name`
     against `name` - a literal tautology, carrying a message about a product
     property. Both are gone. What replaces them can fail: */
  /* 🔑 WHAT THIS LINE CAN AND CANNOT SEE, because its old message named an event it
     cannot detect ("the worker directory MOVED"). `create.workerDir` consults
     `agentDirRecorded`, which reads `store.readProfile(name).dir`; `setProvider`
     writes only `{ provider }` and `writeProfile` MERGES, so no `dir` is ever
     recorded and both sides are the same pure path join. A real move ON DISK
     therefore does NOT red this line -- it is caught by the `deepEqual` above, as a
     CREATED/DELETED pair.
     ⚠️ It is NOT vacuous, though: MEASURED, a mutant making `setProvider` record a
     `dir` reds it by name. So it guards exactly one thing, and now says so. */
  assert.equal(create.workerDir(name), dir,
    'setProvider RECORDED a worker directory, so a workdir-keyed lookup would resolve somewhere new');
});

test('#2811: WHICH of the four writes can abort the switch, asserted rather than described', (t) => {
  /* 🛑 THE CLAIM THIS REPLACES SAID THE TRUST WRITE IS "THE ONLY ONE THAT IS NOT
     BEST-EFFORT". False: inside `setProvider` TWO of the four return REFUSED (the
     trust write and the plist write) and two swallow (the brief rename and the
     profile write).
     ⚠️ AND GATING IS A PROPERTY OF THE CALL SITE, NOT OF `trustCodexFolder`, so
     this arm ASSERTS `setProvider` and no other caller. 📌 Not "says nothing about
     the other three": the next sentence says something about one of them, and a
     topic sentence falsified two lines later is the defect this file keeps
     finding. Recording a measured historical error is a different act from
     enumerating or ranking the callers, which is what the repair removed.
     It used to enumerate them and was wrong about all three, including calling the
     create path non-gating when a throw there rolls the whole creation back. The
     cause was a NAME COLLISION: `trustFolder` (Claude) and `trustCodexFolder` are
     different functions, and the "non-gating" comment I cited is about the former.
     ⭐ That paragraph existed to FIX a measuring-one-path-and-pronouncing-on-the-
     space error and committed the same error in its own sentence. The repair is
     not a better enumeration; it is asserting one site and enumerating none.
     📌 The mechanism is a REAL failure, not an injected one: `config.toml` is made
     read-only, so `trustCodexFolder`'s `appendFileSync` throws EACCES.
     ⚠️ THE FILE, NOT THE DIRECTORY, AND I GOT THAT WRONG FIRST. Chmodding SIGNIN
     to 0o500 changed nothing: directory write permission governs CREATING and
     removing entries, not appending to a file that already exists -- and the arm
     above has already created `config.toml` in this shared sandbox. The test said
     so immediately (`setProvider reported created`), which is the arm working. */
  if (process.getuid && process.getuid() === 0) {
    /* 🛑 t.skip, NOT a bare `return`. A bare return reports the arm as PASSED with
       zero assertions run, which is indistinguishable in the tally from a real
       pass -- and this file's own record claims these arms "cannot pass
       vacuously", which would be false under root. `engine/instructions.test.js`
       already uses t.skip for exactly this mode-bits condition, twice. */
    t.skip('running as root, so the mode bits are ignored');
    return;
  }

  const name = born('setprov-2811-gate');
  const dir = create.workerDir(name);
  const cfg = nodePath.join(SIGNIN, 'config.toml');
  /* The arm above runs first and creates it; do not depend on that ordering. */
  if (!fs.existsSync(cfg)) fs.writeFileSync(cfg, '', 'utf8');
  const before = snapshot(SANDBOX);

  fs.chmodSync(cfg, 0o400); // readable, NOT writable
  const cfgBefore = fs.readFileSync(cfg);
  let sw;
  try { sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN }); }
  finally { fs.chmodSync(cfg, 0o600); }

  /* kosmos#9419: off Windows the person's file is not written at all, so it cannot gate the switch: the switch goes
     through and leaves the file byte-identical. The trust gate still exists where the write does (Windows, and any
     account home other than the person's), which the Windows run of this arm asserts below. */
  if (!PERSON_TRUST) {
    assert.equal(sw.outcome, create.OUTCOME.CREATED, 'the person\'s read-only ~/.codex still blocked the switch: ' + sw.because);
    assert.deepEqual(fs.readFileSync(cfg), cfgBefore, "the person's ~/.codex/config.toml changed");
    return;
  }
  assert.equal(sw.outcome, create.OUTCOME.REFUSED,
    'a failing TRUST write no longer aborts the switch: setProvider reported ' + sw.outcome);
  assert.match(String(sw.because), /let it work in its own folder/,
    'the refusal no longer names the trust write as the reason');

  /* ⇒ AND "nothing was changed" IS PART OF THAT REFUSAL'S OWN SENTENCE, so it is
     asserted rather than assumed: the gate fires FIRST, before any other write. */
  assert.deepEqual(changesBetween(before, snapshot(SANDBOX), SANDBOX), [],
    'the refusal says "nothing was changed" but paths were written before the gate fired');
  assert.equal(create.readJob(name).runner, 'claude', 'the launch job was switched despite the refusal');
  assert.equal(fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), true, 'the brief was renamed despite the refusal');
});

test('#2811: the PLIST write is the second gate, and the trust write has already landed when it fires', (t) => {
  /* 🛑 WHY THIS ARM EXISTS. The header names TWO gates and round 25 converted only
     ONE of them, so "the plist rewrite ... Also gating" was a true sentence with
     nothing holding it. Measured before writing this: no test anywhere drove
     `setProvider`'s plist-REFUSED branch (`grep -rn "startup file"` over
     engine/*.test.js and server.test.js found only setModel, remove and whoami
     arms), while the same grep DOES find the wording elsewhere, so the zero was a
     real absence and not a silent instrument.
     📌 Again a REAL failure rather than an injected one: the plist is made
     read-only, so the write throws EACCES. */
  if (process.getuid && process.getuid() === 0) {
    /* 🛑 t.skip, NOT a bare `return`. A bare return reports the arm as PASSED with
       zero assertions run, which is indistinguishable in the tally from a real
       pass -- and this file's own record claims these arms "cannot pass
       vacuously", which would be false under root. `engine/instructions.test.js`
       already uses t.skip for exactly this mode-bits condition, twice. */
    t.skip('running as root, so the mode bits are ignored');
    return;
  }

  const name = born('setprov-2811-plistgate');
  const dir = create.workerDir(name);
  const cfg = nodePath.join(SIGNIN, 'config.toml');
  /* 🛑 SEED IT, DO NOT INHERIT IT FROM THE ARM ABOVE. The expectation below names
     the verb MODIFIED, which is only true if this file already exists when the
     snapshot is taken. Without this line the arm passes in file order and FAILS
     under `--test-name-pattern`, a shard, or any reorder -- and its red reads as
     "setProvider wrote the wrong set", pointing the reader at the product. The
     sibling arm above carries this exact guard; I wrote it there and then omitted
     it here one round later. */
  if (!fs.existsSync(cfg)) fs.writeFileSync(cfg, '', 'utf8');
  const before = snapshot(SANDBOX);

  fs.chmodSync(jobfix.jobPath(name), 0o400);
  let sw;
  try { sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN }); }
  finally { fs.chmodSync(jobfix.jobPath(name), 0o600); }

  assert.equal(sw.outcome, create.OUTCOME.REFUSED,
    'a failing PLIST write no longer aborts the switch: setProvider reported ' + sw.outcome);
  /* #5500: on Linux the startup file is the systemd unit, and the refusal says so (create.rewriteAgentJob's Linux arm).
     kosmos#8378: on Windows it is the Scheduled Task (win32InstalledOutcome); the read-only task file makes the stand-in
     Task Scheduler's /Create fail, as the read-only plist makes the Mac write fail. */
  const startupSentence = { linux: /could not rewrite systemd unit for setprov-2811-plistgate/, win32: /could not update .*startup task in Task Scheduler/ }[process.platform] || /startup file/;
  assert.match(String(sw.because), startupSentence,
    'the refusal no longer names the startup file as the reason');

  /* ⇒ AND THE ORDER IS PINNED BY THE SAME MEASUREMENT, which is why this asserts a
     set rather than a count: the ONLY thing written is the trust append, so the
     trust write had already landed when the plist gate fired, and nothing after
     the plist write ran at all. */
  assert.deepEqual(changesBetween(before, snapshot(SANDBOX), SANDBOX),
    PERSON_TRUST ? [`MODIFIED ${cfg.slice(SANDBOX.length)}`] : [],   // kosmos#9419: off Windows nothing is written before it
    'the plist gate fired with a different set of writes already done');
  assert.equal(create.readJob(name).runner, 'claude', 'the launch job changed despite the refusal');
  assert.equal(fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), true, 'the brief was renamed after the plist gate refused');
  assert.equal(store.readProfile(name).provider, 'anthropic', 'the profile was stamped after the plist gate refused');
});


test('#2811: the brief RENAME is best-effort, so a failing rename does not abort the switch', (t) => {
  /* 🛑 WHY: the header calls writes 3 and 4 "best-effort: its catch swallows", and
     round 27 measured that NO test in the repo reaches either catch. Both were
     replaced with a throw and every file that exercises `setProvider` was run: no
     throw surfaced. So "swallows" and "gates" were indistinguishable for these two,
     while the header said the four-way split "is now an ASSERTION". These two arms
     make that sentence true.
     📌 Real EACCES again: the worker directory is made non-writable, so the
     same-directory rename throws. Read and execute stay on, so the two
     `existsSync` checks above the rename still behave normally and the rename is
     genuinely reached. */
  if (!CHMOD_VIA_STUB && process.getuid && process.getuid() === 0) { t.skip('running as root, so the mode bits are ignored'); return; }

  const name = born('setprov-2811-renameswallow');
  const dir = create.workerDir(name);
  const cfg = nodePath.join(SIGNIN, 'config.toml');
  if (!fs.existsSync(cfg)) fs.writeFileSync(cfg, '', 'utf8');

  // Readable and listable, NOT writable. kosmos#9269: on Windows the rename's EACCES is forced instead (denyFolderWrites).
  const unblock = CHMOD_VIA_STUB ? denyFolderWrites(dir) : (fs.chmodSync(dir, 0o500), null);
  let sw;
  try { sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN }); }
  finally { if (unblock) unblock(); else fs.chmodSync(dir, 0o700); }

  assert.equal(sw.outcome, create.OUTCOME.CREATED,
    'a failing BRIEF RENAME aborted the switch, so it is a gate and not best-effort: ' + sw.because);
  assert.equal(fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), true, 'the rename did not actually fail, so this arm proves nothing');
  assert.equal(fs.existsSync(nodePath.join(dir, 'AGENTS.md')), false, 'the rename did not actually fail, so this arm proves nothing');

  /* ⇒ AND THE OTHER WRITES STILL HAPPENED. 🔑 THE TWO LINES BELOW ARE NOT THE SAME
     KIND OF ASSERTION, and saying "so the rename gated it" on both was wrong:
     `setProvider` writes plist -> rename -> profile with NO ROLLBACK, so a failure
     at the rename cannot un-write the plist that preceded it.
       - a write BEFORE the mutation point is a CONTROL that this arm is exercising
         what it claims; its red means the arm is invalid, not that the rename gated
       - a write AFTER it is EVIDENCE of non-gating; its red means the rename DID gate
     Message each for what it can actually diagnose. */
  assert.equal(create.readJob(name).runner, 'codex',
    'CONTROL: the plist write (which PRECEDES the rename) did not land, so this arm is not exercising the rename in isolation');
  assert.equal(store.readProfile(name).provider, 'openai',
    'the profile write (which FOLLOWS the rename) did not happen, so the rename did gate it');
});

test('#2811: the PROFILE write is best-effort, so a failing profile write does not abort the switch', (t) => {
  /* The pair of the arm above, for write 4. Real EACCES: the profiles directory is
     made non-writable, and `store.writeProfile` writes a temp file beside the
     target and renames it, so both steps need directory write permission. */
  if (!CHMOD_VIA_STUB && process.getuid && process.getuid() === 0) { t.skip('running as root, so the mode bits are ignored'); return; }

  const name = born('setprov-2811-profileswallow');
  const dir = create.workerDir(name);
  const cfg = nodePath.join(SIGNIN, 'config.toml');
  if (!fs.existsSync(cfg)) fs.writeFileSync(cfg, '', 'utf8');
  const profiles = store.PROFILES;

  const unblock = CHMOD_VIA_STUB ? denyFolderWrites(profiles) : (fs.chmodSync(profiles, 0o500), null);   // kosmos#9269
  let sw;
  try { sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN }); }
  finally { if (unblock) unblock(); else fs.chmodSync(profiles, 0o700); }

  assert.equal(sw.outcome, create.OUTCOME.CREATED,
    'a failing PROFILE write aborted the switch, so it is a gate and not best-effort: ' + sw.because);
  assert.equal(store.readProfile(name).provider, 'anthropic',
    'the profile write did not actually fail, so this arm proves nothing');

  /* ⇒ And everything else still landed. BOTH of these precede the profile write, so
     both are CONTROLS and neither can be evidence that the profile write gated:
     nothing after write 4 exists to observe. See the note in the arm above. */
  assert.equal(create.readJob(name).runner, 'codex',
    'CONTROL: the plist write (which PRECEDES the profile write) did not land, so this arm is not exercising the profile write in isolation');
  assert.equal(fs.existsSync(nodePath.join(dir, 'AGENTS.md')), true,
    'CONTROL: the brief rename (which PRECEDES the profile write) did not happen, so this arm is not exercising the profile write in isolation');
});
