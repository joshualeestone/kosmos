// kosmos#9325 MEASUREMENT ONLY (never merged), for a Windows computer with its antivirus on (Homer's box).
//
// The question: when antivirus refuses a NEW file, is the file left at its name? engine/securewrite.js makes a fresh
// temp file with a 'wx' create. A rule built on swpend-9325 reads "the create failed EPERM AND the name is there" as a
// planted file and refuses the save. That is safe only if an antivirus refusal leaves no name behind; if it leaves
// one, the rule would refuse every save on that computer.
//
// Run:   node tools\avveto-9325.js            (reads settings, then makes and removes small files in two folders)
//        node tools\avveto-9325.js --eicar    (also writes the standard EICAR antivirus TEST string, which is harmless
//                                              but makes Defender show a "threat found" notice and quarantine it)
// It changes no setting. It only reads Defender's state, and every file it makes it tries to remove at the end.
// Paste every line starting MEASURED onto kosmos#9325.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');

const say = (s) => console.log('MEASURED ' + s);
const ps = (cmd) => {
  const r = cp.spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 60000 });
  return (r.stdout || '').trim() || ('(no output' + (r.error ? ', ' + r.error.code : '') + (r.stderr ? ', ' + r.stderr.trim().split('\n')[0] : '') + ')');
};
const made = [];
// What a 'wx' create of a fresh name meets, as securewrite.js makes its temp: the error code, then whether the name is
// there afterwards, at once and after two seconds (a scanner can remove its own leftover a moment later).
function create(label, p, content) {
  made.push(p);
  let code = 'created';
  try {
    const fd = fs.openSync(p, 'wx', 0o600);
    try { if (content !== undefined) fs.writeSync(fd, content); } catch (e) { code = 'created, write ' + e.code; }
    try { fs.closeSync(fd); } catch (e) { code += ', close ' + e.code; }
  } catch (e) { code = e.code; }
  const there = () => { try { fs.lstatSync(p); return 'present'; } catch (e) { return e.code; } };
  const now = there();
  const t = Date.now(); while (Date.now() - t < 2000) { /* wait, synchronously */ }
  let readBack = '-'; try { fs.readFileSync(p); readBack = 'readable'; } catch (e) { readBack = e.code; }
  say(`${label}: create=${code} name-now=${now} name-after-2s=${there()} read=${readBack}`);
}

say(`os ${os.release()} node ${process.version} platform ${process.platform}`);
if (process.platform !== 'win32') { say('not Windows: nothing to measure'); process.exit(0); }
say('defender ' + ps('$s=Get-MpComputerStatus; "realtime=" + $s.RealTimeProtectionEnabled + " antivirus=" + $s.AntivirusEnabled + " engine=" + $s.AMEngineVersion'));
const cfa = ps('(Get-MpPreference).EnableControlledFolderAccess');
say('controlled folder access=' + cfa + ' (0 off, 1 on, 2 audit only)');
say('antivirus products ' + ps('(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntivirusProduct | ForEach-Object { $_.displayName }) -join "; "'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avveto-'));
// CONTROL: an ordinary new file where nothing should refuse it.
create('control, temp folder', path.join(tmp, 'plain.tmp'), 'x');
// Controlled folder access refuses a new file from an app it does not trust in the folders it protects; Documents is
// protected by default. This is the refusal that comes AT the create, the one the rule could mistake for a plant.
const docs = path.join(os.homedir(), 'Documents');
if (fs.existsSync(docs)) create('Documents (protected when controlled folder access is on)', path.join(docs, `kosmos-avveto-9325-${process.pid}.tmp`), 'x');
else say('Documents: no such folder at ' + docs);
if (process.argv.includes('--eicar')) {
  // Defender scans on close: this measures what a refusal AFTER a successful create leaves, for comparison.
  // Built reversed, so this source file itself is never the test string a scanner looks for.
  const eicar = '*H+H$!ELIF-TSET-SURIVITNA-DRADNATS-RACIE$}7)CC7)^P(45XZP\\4[PA@%P!O5X'.split('').reverse().join('');
  create('EICAR test string, temp folder', path.join(tmp, 'eicar.tmp'), eicar);
} else say('EICAR arm not run (add --eicar to run it)');

for (const p of made) { try { fs.rmSync(p, { force: true }); } catch (e) { say(`cleanup ${p}: ${e.code}`); } }
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { say(`cleanup ${tmp}: ${e.code}`); }
say('done');
