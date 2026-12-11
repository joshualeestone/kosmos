'use strict';
/* kosmos#10781 slice 1b THROWAWAY measurement, GitHub-hosted Windows only (never a fleet machine: it installs Claude Code
   into the runner's profile and the control arm lets it update itself). No account: Pete's #10779 stand-in model.

   A Windows agent runs Claude Code as `claude -p --input-format stream-json --output-format stream-json --verbose`
   (engine/win32launch.js), so that is how each arm runs it. The person's Claude Code is installed at OLD first.
     ARM=off      the person's own program, no setting           -> the control: does the updater run in this mode at all?
     ARM=held     a held copy of OLD in its own folder, --settings with env DISABLE_AUTOUPDATER "1",
                  and the person's own settings saying "0"       -> expect the person's install unchanged
     ARM=heldEnv  a held copy, DISABLE_AUTOUPDATER=1 in the process environment only, the person's "0"
                                                                 -> on Linux this one moved the person's install */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const https = require('node:https');

const OLD = process.env.OLD || '2.1.341';
const MINUTES = Number(process.env.MINUTES || 6);
const ARM = process.env.ARM;
const OUT = process.env.OUT || path.join(os.tmpdir(), 'out');
const B = 'https://downloads.claude.ai/claude-code-releases';
fs.mkdirSync(OUT, { recursive: true });
const log = (s) => { console.log(s); fs.appendFileSync(path.join(OUT, 'summary.txt'), s + '\n'); };
const get = (url) => new Promise((ok, no) => https.get(url, (r) => {
  if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) return get(r.headers.location).then(ok, no);
  if (r.statusCode !== 200) return no(new Error(url + ' ' + r.statusCode));
  const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => ok(Buffer.concat(c)));
}).on('error', no));
const sha = (f) => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 12); } catch { return 'none'; } };
const ls = (d) => { try { return fs.readdirSync(d).join(' '); } catch { return '(none)'; } };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

(async () => {
  if (!['off', 'held', 'heldEnv'].includes(ARM)) throw new Error('ARM must be off, held or heldEnv');
  const home = os.homedir();
  log(`arm=${ARM} OLD=${OLD} minutes=${MINUTES} newest=${(await get(B + '/latest')).toString().trim()} home=${home}`);
  const manifest = JSON.parse((await get(`${B}/${OLD}/manifest.json`)).toString());
  const want = manifest.platforms['win32-x64'].checksum;
  const dl = path.join(os.tmpdir(), 'dl'); fs.mkdirSync(dl, { recursive: true });
  const exe = path.join(dl, 'claude.exe');
  fs.writeFileSync(exe, await get(`${B}/${OLD}/win32-x64/claude.exe`));
  const got = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  if (got !== want) { log('CHECKSUM MISMATCH'); process.exit(2); }
  const inst = cp.spawnSync(exe, ['install', OLD], { encoding: 'utf8', timeout: 300000 });
  fs.writeFileSync(path.join(OUT, 'install.txt'), (inst.stdout || '') + (inst.stderr || ''));
  const OWN = path.join(home, '.local', 'bin', 'claude.exe');
  const VERS = path.join(home, '.local', 'share', 'claude', 'versions');
  const ver = (f) => (cp.spawnSync(f, ['--version'], { encoding: 'utf8', timeout: 60000 }).stdout || '').trim();
  log(`person's install: ${OWN} exists=${fs.existsSync(OWN)} sha=${sha(OWN)} version=${ver(OWN)} versions=${ls(VERS)}`);

  const work = path.join(os.tmpdir(), 'work'); fs.mkdirSync(work, { recursive: true });
  const cj = path.join(home, '.claude.json');
  fs.writeFileSync(cj, JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', bypassPermissionsModeAccepted: true,
    projects: { [work]: { hasTrustDialogAccepted: true }, [work.replace(/\\/g, '/')]: { hasTrustDialogAccepted: true } } }));

  let bin = OWN; const args = []; const env = { ...process.env };
  const held = path.join(os.tmpdir(), 'claude-held', OLD);
  if (ARM !== 'off') {
    fs.mkdirSync(held, { recursive: true });
    fs.copyFileSync(exe, path.join(held, 'claude.exe'));
    bin = path.join(held, 'claude.exe');
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ env: { DISABLE_AUTOUPDATER: '0' } }));
    log(`person's settings: ${fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')}`);
  }
  if (ARM === 'held') {
    const s = path.join(os.tmpdir(), 'claude-held', 'settings-ann.json');
    fs.writeFileSync(s, JSON.stringify({ env: { DISABLE_AUTOUPDATER: '1' } }));
    args.push('--settings', s);
  }
  if (ARM === 'heldEnv') env.DISABLE_AUTOUPDATER = '1';
  const heldSha = sha(path.join(held, 'claude.exe'));

  const standin = await require('./standin').start({});
  Object.assign(env, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${standin.port}`, ANTHROPIC_AUTH_TOKEN: 'stand-in', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' });
  delete env.ANTHROPIC_API_KEY;
  const argv = [...args, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', 'haiku', '--dangerously-skip-permissions'];
  log(`start: ${bin} ${argv.join(' ')}`);
  const child = cp.spawn(bin, argv, { cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let outText = ''; child.stdout.on('data', (d) => { outText += d; }); child.stderr.on('data', (d) => { outText += '[err] ' + d; });
  let exited = null; child.on('exit', (c) => { exited = c; });
  const say = (t) => child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: t } }) + '\n');
  await sleep(5000); say('hello');
  for (let i = 1; i <= MINUTES * 2; i++) {
    await sleep(30000);
    if (i % 4 === 0 && exited === null) say('hello again');
    fs.appendFileSync(path.join(OUT, 'snaps.txt'), `t+${i * 30}s own sha=${sha(OWN)} versions=${ls(VERS)} held sha=${heldSha === 'none' ? 'n/a' : sha(path.join(held, 'claude.exe'))} exited=${exited}\n`);
  }
  fs.writeFileSync(path.join(OUT, 'stream.txt'), outText);
  log(`END process exited during the run: ${exited === null ? 'no' : 'yes, ' + exited}`);
  log(`END answers seen (result events): ${(outText.match(/"type":"result"/g) || []).length}`);
  log(`END own launcher sha=${sha(OWN)} version=${ver(OWN)} versions=${ls(VERS)}`);
  log(`END held copy ${heldSha === 'none' ? 'n/a' : (sha(path.join(held, 'claude.exe')) === heldSha ? 'unchanged' : 'CHANGED')}`);
  try { child.kill(); } catch { /* gone */ }
  await standin.stop();
  process.exit(0);
})().catch((e) => { log('ERROR ' + (e && e.message)); process.exit(2); });
