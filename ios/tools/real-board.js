'use strict';
/**
 * kosmos#7840, #7842, #8626: a real throwaway board for ios/KosmosUITests/RealBoardUITests, on a hosted Mac only
 * (.github/workflows/ios-real-board.yml). It starts mobile-shots.js --keep (the one sanctioned throwaway board: temp
 * HOME and data roots, seeded sample team, leak guard), reads the address it prints, and serves a control address:
 *   POST /stop  ends the board (SIGINT to mobile-shots, which stops the board and deletes its data), for #7842's look.
 * Prints "BOARD <url>" and "CONTROL <url>" on stdout once both are up. Exits when the board does.
 *   NODE_PATH=<playwright> node ios/tools/real-board.js
 * Never run it on a person's computer: it is for a CI runner (mobile-shots.js shoots with Playwright first).
 */
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..');
const shots = spawn(process.execPath, [path.join(REPO, 'docs', 'browser-checks', 'mobile-shots.js'),
  '--keep', '--screens', 'home', '--sizes', 'iphone15', '--themes', 'light', '--engines', 'chromium'],
{ cwd: REPO, stdio: ['ignore', 'pipe', 'inherit'] });

let printed = false;
let buf = '';
shots.stdout.on('data', (d) => {
  process.stderr.write(d);
  buf += d;
  const m = /--keep: the throwaway board stays up at (http:\/\/127\.0\.0\.1:\d+)/.exec(buf);
  if (m && !printed) {
    printed = true;
    const control = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/stop') {
        console.log('STOP asked; ending the board');
        shots.kill('SIGINT');
        res.writeHead(200, { 'content-type': 'text/plain' }); res.end('stopping\n');
        return;
      }
      res.writeHead(404); res.end();
    });
    control.listen(0, '127.0.0.1', () => {
      console.log('BOARD ' + m[1] + '/');
      console.log('CONTROL http://127.0.0.1:' + control.address().port);
    });
    shots.on('exit', () => control.close());
  }
});
shots.on('exit', (code, sig) => {
  console.log('the board ended (' + (sig || code) + ')' + (printed ? '' : ': it never came up'));
  process.exit(printed ? 0 : 1);
});
// Asked to stop: Ctrl-C for the board (it deletes its data), and if it has not ended in 30 s, end it and leave, so a
// board that hangs cannot hang the job.
const stop = () => { shots.kill('SIGINT'); setTimeout(() => { shots.kill('SIGKILL'); process.exit(1); }, 30000).unref(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
