'use strict';
/**
 * kosmos#7840, #7842, #8626: a real throwaway board for ios/KosmosUITests/RealBoardUITests, on a hosted Mac only
 * (.github/workflows/ios-real-board.yml). It starts mobile-shots.js --keep (the one sanctioned throwaway board: temp
 * HOME and data roots, seeded sample team, leak guard), reads the address it prints, and serves a control address:
 *   POST /fail  the board's answer to an agent's file list is a 503 with words from now on; GET /failed says how many
 *               times a file list was asked for and not given, refused or unanswered, so a check knows the phone asked
 *               again (kosmos#7842: that rule is about a board that answers, not only a silent one);
 *   POST /come-back  Ada's window comes back on what her saved job runs, as a restart would (kosmos#8626: this board runs
 *               dry, so it saves a switch and restarts nothing); answers that runner;
 *   POST /stop  ends the board (SIGINT to mobile-shots, which stops the board and deletes its data), for #7842's look.
 * The address printed is a pass-through in front of the board, so one read can fail while the rest keep working.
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
// The board's folders go in a temp folder of this run's own, so "the board's home" below can only be this board's.
const TMP = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'real-board-'));
const madeHere = (kind) => {
  const all = fs.readdirSync(TMP).filter((d) => d.startsWith('mshots-' + kind + '-'));
  if (all.length !== 1) throw new Error('expected one ' + kind + ' folder in ' + TMP + ', found ' + all.length);
  return path.join(TMP, all[0]);
};
let shots = null;
function startBoard(openaiPort) {
  return spawn(process.execPath, [path.join(REPO, 'docs', 'browser-checks', 'mobile-shots.js'),
    '--keep', '--screens', 'home', '--sizes', 'iphone15', '--themes', 'light', '--engines', 'chromium'],
  { cwd: REPO, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, TMPDIR: TMP, AGENT_WORKFORCE_OPENAI_MODELS_URL: 'http://127.0.0.1:' + openaiPort + '/v1/models' } });
}


// The seeded team has no instructions and no skills, so the phone would truthfully say there are none, which is not what
// #7840 asks to see. Ada gets one of each, at the path the board itself names, and only inside this run's temp folder.
async function giveAda(board) {
  const r = await (await fetch(board + '/api/agent/ada/instructions')).json();
  const root = madeHere('workers') + path.sep;
  const file = path.join(fs.realpathSync(path.dirname(path.dirname(r.path))), 'ada', 'CLAUDE.md');
  if (!file.startsWith(root)) throw new Error('the board keeps Ada outside this run: ' + r.path);
  const skill = path.join(path.dirname(file), '.claude', 'skills', 'caption-check');
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(file, '# Ada\n\nYou are Ada, the writer. Keep every caption under twelve words.\n');
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: caption-check\ndescription: Check a caption before it is sent\n---\n\nCount the words.\n');
}

// #8626: what the phone's "Switch AI provider" needs. Ada gets a launch job (the board offers a switch only for an agent
// whose job it can read) that runs Claude, and the board's home gets a Claude account and an OpenAI one. Both accounts
// are invented: nobody is signed in, nothing is asked of a provider, and the board runs dry (AGENT_WORKFORCE_DRY_RUN),
// so a switch rewrites the job and starts nothing. That is the limit: no turn is answered here.
function giveAdaAJob() {
  const home = madeHere('home');
  const args = ['/bin/bash', 'supervisor', 'ada', path.join(madeHere('workers'), 'ada'), '/usr/local/bin/claude',
    '/usr/local/bin/tmux', 'ada.log', 'claude-sonnet-5-5'];
  fs.writeFileSync(JOB(), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>com.kosmos.agent.ada</string>'
    + '<key>ProgramArguments</key><array>' + args.map((a) => '<string>' + a + '</string>').join('') + '</array>'
    + '<key>RunAtLoad</key><true/></dict></plist>\n');
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'sam@example.com' } }));
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sample-not-a-key-0001' }), { mode: 0o600 });
}
// The board runs dry on a stand-in tmux, so it saves a switch and says it could not restart the agent. This is the
// restart: Ada's window comes back on whatever her saved job runs, read from that job, never from what the phone asked.
// Answers that runner and its account's folder name.
function comeBack() {
  const job = fs.readFileSync(JOB(), 'utf8');
  const args = [...(/<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(job) || [])[1].matchAll(/<string>([\s\S]*?)<\/string>/g)].map((x) => x[1]);
  const runner = args[8] || 'claude';
  const panes = path.join(madeHere('data'), 'fake-panes');
  const fleet = require(path.join(REPO, 'test-support', 'fleet'));
  const line = fleet.line({ session: 'ada-discord', claim: 'ada', title: 'Ada', runner: runner === 'claude' ? '' : runner, ...(runner === 'claude' ? {} : { command: runner }) });
  const all = fs.readFileSync(panes, 'utf8').split('\n');
  const at = all.findIndex((l) => l.includes('ada-discord'));
  if (at < 0) throw new Error('no window for Ada');
  all[at] = line;
  fs.writeFileSync(panes, all.join('\n'));
  return runner;
}
const JOB = () => path.join(madeHere('launch'), 'com.kosmos.agent.ada.plist');

// The pass-through. Everything goes to the board as it came, with the board's own address as Host and Origin (the board
// refuses a page from elsewhere), except an agent's file list once /fail is asked.
let failing = false;
let failed = 0;
let stopAsked = false;
const FILES = /^\/api\/agent\/[^/]+\/files(\?|$)/;
function passThrough(board) {
  const to = new URL(board);
  return http.createServer((req, res) => {
    if (failing && req.method === 'GET' && FILES.test(req.url)) {
      failed += 1;
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, because: 'the folder is busy just now' }));
      return;
    }
    const headers = { ...req.headers, host: to.host };
    if (headers.origin) headers.origin = to.origin;
    const up = http.request({ host: to.hostname, port: to.port, method: req.method, path: req.url, headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on('error', () => {   // the board is gone: no answer, as the phone would see it
      if (req.method === 'GET' && FILES.test(req.url)) failed += 1;
      res.destroy();
    });
    res.on('close', () => up.destroy());
    req.pipe(up);
  });
}

let printed = false;
let buf = '';
// OpenAI's list of models, for the invented key: asked by the board to check the account and to fill the phone's menu.
const openai = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ object: 'list', data: [{ id: 'gpt-5.6', object: 'model' }, { id: 'gpt-5.6-mini', object: 'model' }] }));
});
openai.listen(0, '127.0.0.1', () => {
shots = startBoard(openai.address().port);
shots.stdout.on('data', (d) => {
  process.stderr.write(d);
  buf += d;
  const m = /--keep: the throwaway board stays up at (http:\/\/127\.0\.0\.1:\d+)/.exec(buf);
  if (m && !printed) {
    printed = true;
    const control = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/stop') {
        console.log('STOP asked; ending the board');
        failing = false;
        stopAsked = true;
        shots.kill('SIGINT');
        res.writeHead(200, { 'content-type': 'text/plain' }); res.end('stopping\n');
        return;
      }
      if (req.method === 'POST' && req.url === '/fail') { failing = true; res.writeHead(200); res.end('failing\n'); return; }
      if (req.method === 'POST' && req.url === '/come-back') {
        let said; try { said = comeBack(); } catch (e) { said = 'failed: ' + e.message; }
        console.log('Ada came back on: ' + said);
        res.writeHead(200); res.end(said); return;
      }
      if (req.method === 'GET' && req.url === '/failed') { res.writeHead(200); res.end(String(failed)); return; }
      res.writeHead(404); res.end();
    });
    const front = passThrough(m[1]);
    control.listen(0, '127.0.0.1', async () => {
      try { await giveAda(m[1]); giveAdaAJob(); } catch (e) { console.error('seeding Ada failed: ' + e.message); stop(); return; }
      await new Promise((up) => front.listen(0, '127.0.0.1', up));
      console.log('BOARD http://127.0.0.1:' + front.address().port + '/');
      console.log('CONTROL http://127.0.0.1:' + control.address().port);
    });
  }
});
shots.on('exit', (code, sig) => {
  if (stopAsked) { console.log('the board ended (' + (sig || code) + ') as asked; the pass-through answers nobody until this is stopped'); return; }
  console.log('the board ended (' + (sig || code) + ')' + (printed ? '' : ': it never came up'));
  process.exit(printed ? 0 : 1);
});
});
// Asked to stop: Ctrl-C for the board (it deletes its data), and if it has not ended in 30 s, end it and leave, so a
// board that hangs cannot hang the job.
const stop = () => { if (!shots) process.exit(1); if (shots.exitCode !== null || shots.signalCode) process.exit(0); shots.kill('SIGINT'); setTimeout(() => { shots.kill('SIGKILL'); process.exit(1); }, 30000).unref(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
