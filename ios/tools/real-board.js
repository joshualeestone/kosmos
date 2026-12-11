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
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..');
const shots = spawn(process.execPath, [path.join(REPO, 'docs', 'browser-checks', 'mobile-shots.js'),
  '--keep', '--screens', 'home', '--sizes', 'iphone15', '--themes', 'light', '--engines', 'chromium'],
{ cwd: REPO, stdio: ['ignore', 'pipe', 'inherit'] });

// The seeded team has no instructions and no skills, so the phone would truthfully say there are none, which is not what
// #7840 asks to see. Ada gets one of each, at the path the board itself names, and only inside this run's temp folder.
async function giveAda(board) {
  const r = await (await fetch(board + '/api/agent/ada/instructions')).json();
  const root = path.join(fs.realpathSync(os.tmpdir()), 'mshots-workers-');
  const file = path.join(fs.realpathSync(path.dirname(path.dirname(r.path))), 'ada', 'CLAUDE.md');
  if (!file.startsWith(root)) throw new Error('the board keeps Ada outside this run: ' + r.path);
  const skill = path.join(path.dirname(file), '.claude', 'skills', 'caption-check');
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(file, '# Ada\n\nYou are Ada, the writer. Keep every caption under twelve words.\n');
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: caption-check\ndescription: Check a caption before it is sent\n---\n\nCount the words.\n');
}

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
    control.listen(0, '127.0.0.1', async () => {
      try { await giveAda(m[1]); } catch (e) { console.error('seeding Ada failed: ' + e.message); stop(); return; }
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
