'use strict';

/* kosmos#9389: the Windows PowerShell 5.1 that checks an Antigravity download's signature gets no PSModulePath. A
   board started from a PowerShell 7 window carries 7's module path; with it, 5.1 cannot load
   Microsoft.PowerShell.Security, and Google's genuine download was refused as unsigned (measured on windows-latest,
   run 46268443591). The pure arm runs on any host; the other asks Windows itself, so it runs only on Windows with
   PowerShell 7 installed (windows-latest has it). */

require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const runners = require('./runners');

test('the signature check\'s environment drops PSModulePath in any spelling and keeps the rest', () => {
  const base = { PSModulePath: 'C:\\a', psmodulepath: 'C:\\b', PSMODULEPATH: 'C:\\c', Path: 'C:\\Windows', SystemRoot: 'C:\\Windows' };
  const env = runners.signatureEnv(base, 'C:\\x\\agy.exe');
  assert.deepEqual(Object.keys(env).filter((k) => k.toUpperCase() === 'PSMODULEPATH'), []);
  assert.equal(env.Path, 'C:\\Windows');
  assert.equal(env.KOSMOS_SIGNED_FILE, 'C:\\x\\agy.exe');
  assert.equal(base.PSModulePath, 'C:\\a', 'the board\'s own environment is not changed');
});

const PS7_MODULES = 'C:\\Program Files\\PowerShell\\7\\Modules';
const WIN = process.platform === 'win32';
const HAS_PS7 = WIN && fs.existsSync(PS7_MODULES);

test('on Windows, a signed file reads as signed even when the board carries PowerShell 7\'s module path', { skip: HAS_PS7 ? false : 'needs Windows with PowerShell 7 installed (windows-latest has it)' }, async () => {
  const ps = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const file = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');   // signed by Microsoft
  const saved = process.env.PSModulePath;
  process.env.PSModulePath = [PS7_MODULES, saved].filter(Boolean).join(';');
  try {
    // The control: with that module path left in, 5.1 cannot load the module, so the bad case exists on this box.
    const inherited = await new Promise((resolve) => execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', '(Get-AuthenticodeSignature -LiteralPath $env:KOSMOS_SIGNED_FILE).Status'],
      { windowsHide: true, timeout: 60000, env: Object.assign({}, process.env, { KOSMOS_SIGNED_FILE: file }) }, (err, stdout, stderr) => resolve({ err, out: String(stdout).trim(), stderr: String(stderr) })));
    // It must fail for THIS reason (the text measured in run 46268443591), not for any reason: a missing
    // powershell.exe or a timeout would also not read Valid, and would prove nothing about the module path.
    assert.match(inherited.stderr + ' ' + (inherited.err ? inherited.err.message : ''), /Microsoft\.PowerShell\.Security/,
      'the control did not fail on the Security module: ' + JSON.stringify(inherited));
    assert.ok(inherited.err || inherited.out !== 'Valid', 'the control no longer reproduces: 5.1 read the signature with 7\'s module path left in, so '
      + 'this box cannot show the #9389 failure and the arm below proves nothing here. Re-measure before changing the fix: ' + JSON.stringify(inherited));
    const sig = await runners.authenticodeOf(file);
    assert.equal(sig.status, 'Valid', JSON.stringify(sig));
    assert.match(sig.subject, /Microsoft/);
  } finally {
    if (saved === undefined) delete process.env.PSModulePath; else process.env.PSModulePath = saved;
  }
});
