// The stdin reader of install/kosmos (cmd stdin), as the CI abort saw it: fd 0 a regular file, fd 1 a fifo, fd 2 a socket.
const cp = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
const src = fs.readFileSync('install/kosmos', 'utf8');
const a = src.indexOf("const input = process.stdin; const chunks"); const b = src.indexOf("\n  ')", a); let code = src.slice(a, b);
if (!/input\.pause\(\)/.test(code)) throw new Error('reader not found');
const mode = process.argv[2]; const N = Number(process.argv[3]); const P = Number(process.argv[4]);
if (mode === 'destroy') code = code.replace(/input\.pause\(\); if \(typeof input\.unref === "function"\) input\.unref\(\);/, 'input.pause(); if (typeof input.destroy === "function") input.destroy();'); if (mode === 'destroy' && !/input\.destroy\(\)/.test(code)) throw new Error('arm');
const f = path.join(os.tmpdir(), 'rd-' + process.pid + '.js'); fs.writeFileSync(f, code);
const inp = path.join(os.tmpdir(), 'in-' + process.pid + '.txt'); fs.writeFileSync(inp, 'a `tick` and $dollar\n');
let started = 0, done = 0; const tally = {}; const first = [];
function one() {
  if (started >= N) return; started++;
  const fd = fs.openSync(inp, 'r');
  const c = cp.spawn('/bin/bash', ['-c', 'x="$(KOSMOS_STDIN_QUIET_S=3 KOSMOS_STDIN_STRICT=0 "$1" "$2")"; r=$?; exit $r', 'x', process.execPath, f], { stdio: [fd, 'pipe', 'pipe'] });
  fs.closeSync(fd); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.stdout.on('data', () => {});
  c.on('close', (code2, sig) => { const k = sig || String(code2); tally[k] = (tally[k] || 0) + 1; if (k !== '0' && first.length < 3) first.push(err.slice(0, 300)); done++; if (done === N) { console.log('ROW node=' + process.version + ' mode=' + mode + ' n=' + N + ' tally=' + JSON.stringify(tally) + ' ' + first.map((x) => x.replace(/\n/g, ' ')).join(' | ')); } one(); });
}
for (let i = 0; i < P; i++) one();
