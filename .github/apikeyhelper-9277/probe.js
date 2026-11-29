'use strict';
/* kosmos#9277 probe (never merged), round 2. Does the apiKeyHelper Kosmos writes for an API-key Claude account,
   `cat '<keyfile>'`, give Claude Code its key on Windows? Each variant gets a fresh CLAUDE_CONFIG_DIR whose
   settings.json holds only apiKeyHelper, and a key file holding a FAKE key unique to the variant. Claude Code is
   pointed (ANTHROPIC_BASE_URL) at a local server that RECORDS the x-api-key it is sent and refuses it at once, so
   the measurement is the header itself: the variant's own key arrived (the helper worked), or nothing did. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const accounts = require(path.join(process.cwd(), 'engine', 'claudeaccounts.js'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'k9277-'));
const arm = process.argv[2] || 'unknown';
const seen = [];   // every x-api-key the server was sent
const server = http.createServer((req, res) => {
  seen.push(String(req.headers['x-api-key'] || '(none)'));
  req.resume();
  res.writeHead(401, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
});

function run(name, helperFor) {
  return new Promise((resolve) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    const key = 'sk-ant-api03-k9277-' + name.replace(/[^A-Za-z0-9]/g, '') + '-NOTREAL';
    const keyPath = path.join(dir, '.kosmos-claude-apikey');
    fs.writeFileSync(keyPath, key);   // no trailing newline, as storeKey writes it
    const helper = helperFor(dir, keyPath, key);
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ apiKeyHelper: helper }, null, 2));
    const env = { ...process.env, CLAUDE_CONFIG_DIR: dir, ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + server.address().port };
    delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN; delete env.CLAUDE_CODE_OAUTH_TOKEN;
    const before = seen.length;
    let out = '';
    const child = spawn('claude', ['-p', 'Reply with the single word ok.'], { env, cwd: dir, shell: true });
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => { try { child.kill(); } catch {} }, 90000);
    child.on('close', (code) => {
      clearTimeout(t);
      const got = seen.slice(before);
      const mine = got.some((k) => k.trim() === key);
      const named = /apiKeyHelper failed[^\n]*/i.exec(out);
      console.log('\n==== ' + arm + ' / ' + name + ' ====');
      console.log('helper: ' + helper);
      console.log('exit: ' + code + '; requests: ' + got.length + '; keys seen: ' + JSON.stringify([...new Set(got)]));
      if (named) console.log('named: ' + named[0].slice(0, 200));
      console.log('VERDICT ' + arm + ' / ' + name + ': ' + (mine ? 'KEY ARRIVED (the helper worked)' : named ? 'HELPER FAILED' : 'NO KEY ARRIVED'));
      resolve();
    });
  });
}

server.listen(0, '127.0.0.1', async () => {
  // A: exactly what Kosmos writes today.
  await run('A-kosmos-cat', (dir) => accounts.apiKeyHelperCommand(dir));
  // P: a POSITIVE control a cmd.exe and a bash can both run: echo the key itself. It must arrive.
  await run('P-control-echo', (dir, keyPath, key) => 'echo ' + key);
  // N: a NEGATIVE control: the helper exits 7 and prints nothing. No key may arrive.
  await run('N-control-exit7', () => 'exit 7');
  // C: candidate, node reading the file (Kosmos ships node; no shell builtin needed).
  await run('C-node', (dir, keyPath) => '"' + process.execPath + '" -e "process.stdout.write(require(\'fs\').readFileSync(process.argv[1],\'utf8\'))" "' + keyPath + '"');
  // T: candidate, cmd.exe's own type.
  await run('T-cmd-type', (dir, keyPath) => 'type "' + keyPath + '"');
  // D: candidate, PowerShell.
  await run('D-powershell', (dir, keyPath) => "powershell -NoProfile -Command Get-Content -Raw -LiteralPath '" + keyPath + "'");
  console.log('\nclaude version: ' + require('child_process').execSync('claude --version', { encoding: 'utf8' }).trim());
  server.close();
});
