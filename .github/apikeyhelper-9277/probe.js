'use strict';
/* kosmos#9277 probe (never merged). Does the apiKeyHelper Kosmos writes for an API-key Claude account,
   `cat '<keyfile>'`, give Claude Code its key on Windows? Each variant gets a fresh CLAUDE_CONFIG_DIR whose
   settings.json holds only apiKeyHelper, and a key file with a FAKE key. If the helper runs, Claude Code sends
   the fake key and the API refuses it as invalid; if the helper fails, no key is sent at all. The two read
   differently, which is the measurement. A marker variant records which shell ran the helper. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const accounts = require(path.join(process.cwd(), 'engine', 'claudeaccounts.js'));

const FAKE = 'sk-ant-api03-kosmos9277fakekeyNOTREAL0000000000000000000000000000000000000000000000000000-AAAAAAAA';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'k9277-'));
const arm = process.argv[2] || 'unknown';

function run(name, helperFor) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  const keyPath = path.join(dir, '.kosmos-claude-apikey');
  fs.writeFileSync(keyPath, FAKE);   // no trailing newline, as storeKey writes it
  const marker = path.join(dir, 'shell-marker.txt');
  const helper = helperFor(dir, keyPath, marker);
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ apiKeyHelper: helper }, null, 2));
  const env = { ...process.env, CLAUDE_CONFIG_DIR: dir };
  delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN; delete env.CLAUDE_CODE_OAUTH_TOKEN;
  const r = spawnSync('claude', ['-p', 'Reply with the single word ok.', '--debug'], {
    env, cwd: dir, encoding: 'utf8', timeout: 150000, shell: true,
  });
  const out = String(r.stdout || '') + '\n' + String(r.stderr || '');
  const lines = out.split(/\r?\n/).filter((l) => /apikeyhelper|api key|invalid|401|authenticat|not logged|login|x-api-key|error/i.test(l));
  console.log('\n==== ' + arm + ' / ' + name + ' ====');
  console.log('helper: ' + helper);
  console.log('exit: ' + r.status + (r.error ? ' spawn-error ' + r.error.code : '') + (r.signal ? ' signal ' + r.signal : ''));
  console.log('marker: ' + (fs.existsSync(marker) ? JSON.stringify(fs.readFileSync(marker, 'utf8')) : '(none)'));
  console.log('relevant lines (' + lines.length + '):');
  for (const l of lines.slice(0, 40)) console.log('  | ' + l.slice(0, 300));
  const verdict = /invalid (x-)?api[- ]?key|invalid_api_key|authentication_error|401/i.test(out) ? 'KEY-SENT (helper ran)'
    : /apikeyhelper/i.test(out) ? 'HELPER-FAILED (named)' : 'NO-KEY or OTHER';
  console.log('VERDICT ' + arm + ' / ' + name + ': ' + verdict);
}

// A: exactly what Kosmos writes today.
run('A-kosmos-cat', (dir) => accounts.apiKeyHelperCommand(dir));
// B: a CONTROL that must fail: the helper exits 7 and prints nothing.
run('B-control-exit7', () => 'exit 7');
// C: a candidate win32 form, node reading the file (no shell builtin needed).
run('C-node', (dir, keyPath) => '"' + process.execPath + '" -e "process.stdout.write(require(\'fs\').readFileSync(process.argv[1],\'utf8\'))" "' + keyPath + '"');
// D: a candidate win32 form for PowerShell.
run('D-powershell', (dir, keyPath) => "powershell -NoProfile -Command Get-Content -Raw -LiteralPath '" + keyPath + "'");
// E: which shell runs the helper: bash prints $0, PowerShell prints its version table's type.
run('E-shell-id', (dir, keyPath, marker) => 'echo "$0|$PSVersionTable|%COMSPEC%" > \'' + marker + "'; cat '" + keyPath + "'");
console.log('\nclaude version: ' + String(spawnSync('claude', ['--version'], { encoding: 'utf8', shell: true }).stdout).trim());
