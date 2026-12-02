'use strict';
/**
 * kosmos#8439: the kill proof Splinter asked for (12-01), for Homer to run on the Windows box. Throwaway only: it makes
 * one folder under %TEMP%, never reads or changes anything else, and removes it at the end. It loads
 * engine/win32rootacl.js and engine/win32recordacl.js only (neither loads the store), so no real data folder is resolved.
 *
 *   node .claude/plans/rootacl-8439-killproof.js
 *
 * For each of the two icacls calls (grant, then strip), a child process runs the REAL ensurePrivateRoot with the real
 * icacls.exe, and kills itself (TerminateProcess, as kill -9) the moment that call returns, so the next call never
 * runs. Then, in this process:
 *   1. every file in the folder is still readable by the person (no lockout after the kill);
 *   2. a normal start (ensurePrivateRoot, nothing injected) finishes the job: outcome 'protected', every file private,
 *      still readable, and a further start has nothing to do.
 * A control first proves the folder really is loose (a file readable by Users) before each run.
 * Prints one PASS or FAIL line per arm and exits non-zero on any FAIL.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

if (process.platform !== 'win32') { console.log('Windows only'); process.exit(2); }
const ENGINE = path.join(__dirname, '..', '..', 'engine');
const rootacl = require(path.join(ENGINE, 'win32rootacl'));
const recordacl = require(path.join(ENGINE, 'win32recordacl'));
const ICACLS = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
const icacls = (...args) => {
  const r = cp.spawnSync(ICACLS, args, { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('icacls ' + args.join(' ') + ': ' + r.stdout + r.stderr);
};

/* The child: run ensurePrivateRoot with real icacls, and die right after call number KILL_AFTER. */
if (process.argv[2] === '--child') {
  const root = process.argv[3];
  const killAfter = Number(process.argv[4]);
  let n = 0;
  rootacl.ensurePrivateRoot(root, {
    icacls: async (args) => {
      icacls(...args);
      if (++n === killAfter) process.kill(process.pid, 'SIGKILL');   // TerminateProcess: nothing after this runs
    },
  }).then((r) => { console.log('CHILD NOT KILLED: ' + JSON.stringify(r)); process.exit(3); });
  return;
}

const verdictOf = async (p) => rootacl.decide(await recordacl.readAcls([p])).verdict;
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'PASS ' : 'FAIL ') + what); if (!ok) failed++; };

(async () => {
  for (const [killAfter, name] of [[1, 'killed after the grant call'], [2, 'killed after the strip call']]) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-killproof-'));
    try {
      icacls(base, '/grant', '*S-1-5-32-545:(OI)(CI)RX');   // a loose parent, like C:\tmp
      const root = path.join(base, 'Kosmos');
      fs.mkdirSync(path.join(root, 'worlds', 'w1'), { recursive: true });
      const files = [path.join(root, 'board.token'), path.join(root, 'worlds', 'w1', 'member.key')];
      for (const f of files) fs.writeFileSync(f, 'secret');
      check(await verdictOf(files[0]) === 'protect', `${name}: control, the token is readable by Users before`);

      const child = cp.spawnSync(process.execPath, [__filename, '--child', root, String(killAfter)], { encoding: 'utf8', windowsHide: true });
      check(child.status !== 0 && !/CHILD NOT KILLED/.test(child.stdout), `${name}: the child died at that point (status ${child.status})`);

      for (const f of files) {
        let ok = false;
        try { ok = fs.readFileSync(f, 'utf8') === 'secret'; } catch { ok = false; }
        check(ok, `${name}: ${path.relative(root, f)} still readable by the person right after the kill`);
      }

      const r = await rootacl.ensurePrivateRoot(root);
      check(r.outcome === 'protected' || r.outcome === 'private', `${name}: the next start finishes: ${JSON.stringify(r)}`);
      for (const f of files) {
        check(await verdictOf(f) === 'private', `${name}: ${path.relative(root, f)} is private after the next start`);
        check(fs.readFileSync(f, 'utf8') === 'secret', `${name}: ${path.relative(root, f)} still readable after the next start`);
      }
      const again = await rootacl.ensurePrivateRoot(root);
      check(again.outcome === 'private', `${name}: a further start has nothing to do: ${JSON.stringify(again)}`);
    } finally {
      try { icacls(base, '/reset', '/T', '/C', '/Q'); } catch { /* removal below says if it cannot */ }
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      check(!fs.existsSync(base), `${name}: the throwaway folder is gone`);
    }
  }
  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
})();
