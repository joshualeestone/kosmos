'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #9390: when Kosmos cannot CHECK an Antigravity download's signature on Windows (PowerShell times out, is missing,
 * errors, or prints nothing), the person is told it could not check, with the reason, and never "not signed by Google".
 * The file is discarded either way. This drives the real authenticodeOf through the installer, with child_process's
 * execFile replaced BEFORE runners.js is loaded (it takes execFile at load), so each arm is what Windows would hand it.
 *
 *   node -r ./tools/no-schtasks-preload.cjs --test engine/runners.agysig.unchecked-9390.test.js
 */
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const cp = require('node:child_process');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agyunchecked-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners');
process.env.KOSMOS_NO_LEGACY_MIGRATION = '1';

/* What the fake PowerShell does next: { err, stdout } handed to the callback. Only the signature read is faked; any
   other execFile call goes to the real one. */
let next = null;
const realExecFile = cp.execFile;
cp.execFile = function fakeExecFile(file, args, opts, cb) {
  if (/powershell\.exe$/i.test(String(file)) && Array.isArray(args) && String(args[args.length - 1]).includes('Get-AuthenticodeSignature')) {
    const n = next;
    setImmediate(() => cb(n.err || null, n.stdout || '', ''));
    return { on() {}, kill() {} };
  }
  return realExecFile.apply(this, arguments);
};

const test = require('node:test');
const assert = require('node:assert/strict');
const runners = require('./runners');

test.after(() => { cp.execFile = realExecFile; fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const BYTES = Buffer.from('MZ pretend agy.exe ' + 'x'.repeat(1000));
const SHA = crypto.createHash('sha512').update(BYTES).digest('hex');
const MANIFEST = { version: '1.2.11', url: 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.2.11-6016716732497920/windows-x64/cli_windows_x64.exe', sha512: SHA };
const GOOGLE_JSON = JSON.stringify({ status: 'Valid', subject: 'CN=Google LLC, O=Google LLC, L=Mountain View, S=California, C=US, SERIALNUMBER=3582691' });
function opts(calls) {
  return {
    arch: 'x64',
    fetchManifest: async () => MANIFEST,
    download: async (url, file) => { fs.writeFileSync(file, BYTES, { mode: 0o755 }); },
    // no `signature` seam: the real authenticodeOf runs, against the fake execFile above
    prove: (bin, done) => { calls.prove.push(bin); done(null, '1.2.11\n'); },
  };
}
function wipe() { fs.rmSync(path.join(SANDBOX, 'runners'), { recursive: true, force: true }); }
const W = { platform: 'win32' };
const failed = (msg, extra) => Object.assign(new Error(msg), extra);

const UNCHECKED = [
  ['a timeout', { err: failed('Command failed', { killed: true, signal: 'SIGTERM' }) }, 'Windows did not answer in time'],
  ['a timeout reported as ETIMEDOUT', { err: failed('Command failed', { code: 'ETIMEDOUT' }) }, 'Windows did not answer in time'],
  ['far too much output', { err: failed('stdout maxBuffer length exceeded', { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }) }, 'Windows PowerShell answered with far more than a signature'],
  ['PowerShell refused a start', { err: failed('spawn powershell.exe EACCES', { code: 'EACCES' }) }, 'Windows would not start PowerShell (EACCES)'],
  ['no PowerShell', { err: failed('spawn powershell.exe ENOENT', { code: 'ENOENT' }) }, 'Windows PowerShell is not where Windows keeps it'],
  ['PowerShell stopped', { err: failed('Command failed', { signal: 'SIGKILL' }) }, 'Windows PowerShell was stopped (SIGKILL)'],
  ['PowerShell\'s own error', {
    err: failed('Command failed: powershell.exe -NoProfile -Command $s = Get-AuthenticodeSignature\n'
      + "Get-AuthenticodeSignature : The 'Get-AuthenticodeSignature' command was found in the module 'Microsoft.PowerShell.Security', but the module could not be loaded.\n"
      + 'At line:1 char:6\n+ $s = Get-AuthenticodeSignature -LiteralPath $env:KOSMOS_SIGNED_FILE; ...', { code: 1 }),
  }, "Get-AuthenticodeSignature : The 'Get-AuthenticodeSignature' command was found in the module 'Microsoft.PowerShell.Security', but the module could not be loaded."],
  // The shape #9389 really produced: the script does not stop on a cmdlet error, so it exits 0 and prints an empty status.
  ['the Security module would not load (exit 0, empty status)', { stdout: '{"subject":"","status":""}' }, 'Windows PowerShell gave no signature status for the download'],
  ['CLIXML only on stderr', { err: failed('Command failed: powershell.exe -NoProfile\n#< CLIXML\n<Objs Version="1.1.0.1"><S S="Error">x</S></Objs>', { code: 1 }) }, 'Windows PowerShell ended with code 1'],
  ['an error whose position lines come first', { err: failed('Command failed: powershell.exe -NoProfile\nAt line:1 char:6\n+ $s = Get-AuthenticodeSignature\nCategoryInfo : x\nFullyQualifiedErrorId : y\nthe real reason', { code: 1 }) }, 'the real reason'],
  ['an exit with no reason', { err: failed('Command failed: powershell.exe -NoProfile', { code: 1 }) }, 'Windows PowerShell ended with code 1'],
  ['nothing printed', { stdout: '' }, 'Windows PowerShell answered in a form Kosmos could not read'],
];

for (const [name, answer, reason] of UNCHECKED) {
  test(`install: a signature check that could not run (${name}) says so, with the reason, and still discards the file`, async () => {
    wipe();
    next = answer;
    const calls = { prove: [] };
    const r = await runners.installAntigravityWin32(opts(calls));
    assert.equal(r.ok, false);
    assert.equal(r.because, `Kosmos could not check the Antigravity download's signature on this computer (${reason}), so it was discarded`);
    assert.doesNotMatch(r.because, /not signed by Google/);
    assert.equal(calls.prove.length, 0);
    assert.equal(runners.resolveBin('antigravity', W).present, false);
  });
}

test('control: a check that RAN and found another signer still says "not signed by Google"', async () => {
  wipe();
  next = { stdout: JSON.stringify({ status: 'Valid', subject: 'CN=Evil LLC, O=Evil LLC' }) };
  const calls = { prove: [] };
  const r = await runners.installAntigravityWin32(opts(calls));
  assert.equal(r.ok, false);
  assert.match(r.because, /not signed by Google/);
  assert.doesNotMatch(r.because, /could not check/);
  assert.equal(calls.prove.length, 0);
});

test('control: Google\'s signature read through the same fake installs (the fake reaches authenticodeOf)', async () => {
  wipe();
  next = { stdout: GOOGLE_JSON };
  const calls = { prove: [] };
  const r = await runners.installAntigravityWin32(opts(calls));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(calls.prove.length, 1);
});
