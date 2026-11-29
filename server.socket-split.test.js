'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #668: the board and the launchd supervisor each resolve which tmux server
 * to talk to from their OWN environment, and when they disagree the board
 * published "Not running" -- state stopped, confidence structured -- about an
 * agent whose job launchd said was RUNNING the whole time. A confident
 * negative manufactured from a socket assumption: creation said "started it",
 * the board said "Not running" forever, and a full-permission agent ran where
 * nothing could see, reach, or stop it (witnessed live on the first-run
 * journey walk, 2026-08-24).
 *
 * The fix has two seams; this file drives the roster one: an offline row
 * whose job holds a live process refuses the confident "stopped" (state
 * unknown, confidence none, jobRunningUnseen) and its sentence names the two
 * disagreeing facts. The plist seam (TMUX_TMPDIR carried into the job) is
 * pinned in engine/create.test.js.
 *
 * Same harness as server.leftover-removable.test.js: the real server against
 * a sandboxed store with a stub tmux reporting an empty fleet. launchd's
 * answer is faked through create.setRunner INSIDE the child, because the
 * probes call /bin/launchctl by absolute path and this suite must not depend
 * on -- or touch -- the launchd of the machine running it.
 */

const test = require('node:test');
const store = require('./engine/store');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = __dirname;
const create = require('./engine/create');
const jobfix = require('./test-support/jobfixture');   // #5500: the agent's job as this platform keeps it (plist / systemd unit)

/* #5658 (Renet, a loaded full-suite run): the control half rendered a missing ghost row as a TypeError. Under load the
   likeliest path (review 2, measured with a stub tmux slower than status.js's 5 s tmux wait) is the pane list read
   timing out: listPanes throws and /api/status answers 500 with { error, detail } and no agents at all. The route can
   also leave the offline list empty on a poll it cannot account for (server.js couldNotAccount, notRunning null; not
   reachable with this empty stub, which reads as zero unreadable lines) or when the survey of created agents fails.
   None of these is this test's subject, so the board is read again (a fresh one each time) until the ghost row is
   there, up to READS times. A row still missing after that fails in ghostRow with the server's own words.
   Weakest premise: a route that fails one poll in three now passes; one that fails every poll still fails. */
const READS = 3;
const ghostOf = (status) => (status.agents || []).find((a) => a.sessionName === 'ghost');
/**
 * A board with one created-looking agent (profile, folder, job) that has no
 * visible session, with launchd answering `list` as the caller says. Returns
 * the parsed /api/status. #5500: on Linux the job is a systemd unit and systemd answers `list-units` (the active
 * units) as the caller says instead.
 */
function boardWithUnseenAgent(launchctlListStdout, systemdActiveUnits) {
  let status = null;
  for (let i = 0; i < READS; i++) {
    status = readBoardOnce(launchctlListStdout, systemdActiveUnits);
    if (ghostOf(status)) return status;
  }
  return status;
}
/* The row under test, or a failure that says why it is missing (#5658). */
function ghostRow(status, what) {
  const row = ghostOf(status);
  const counts = status && status.counts;
  assert.ok(row, `${what}: no ghost row in ${READS} reads of /api/status`
    + (!counts ? ` (the last answer was not a roster: ${JSON.stringify({ error: status && status.error, detail: status && status.detail })};`
      + ' for example the pane list read timing out under load)'
      : counts.notRunning === null ? ' (the last one withheld the offline list: it reported pane lines it could not read)'
        : ' (the agent fell out of the roster, its row failed to compose, or the survey of created agents failed every time)'));
  return row;
}
/* Review 2: the sandbox is removed whatever happens after it is made (setup included), and a removal that fails never
   replaces the error that ended the read. */
function readBoardOnce(launchctlListStdout, systemdActiveUnits) {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-split-'));
  try { return readBoardIn(sb, launchctlListStdout, systemdActiveUnits); }
  finally { try { fs.rmSync(sb, { recursive: true, force: true }); } catch { /* a leftover temp folder, never the verdict */ } }
}
function readBoardIn(sb, launchctlListStdout, systemdActiveUnits) {
  const profiles = nodePath.join(sb, 'data', store.APP, 'profiles');
  const launch = nodePath.join(sb, 'launch');
  const worker = nodePath.join(sb, 'workers', 'ghost');
  fs.mkdirSync(profiles, { recursive: true });
  fs.mkdirSync(launch, { recursive: true });
  fs.mkdirSync(worker, { recursive: true });

  fs.writeFileSync(nodePath.join(profiles, 'ghost.json'),
    JSON.stringify({ role: 'Researcher', displayName: 'Ghost' }));
  fs.writeFileSync(jobfix.jobPathAt(launch, 'ghost'),
    jobfix.jobFor('ghost', '/bin/echo', '/opt/homebrew/bin/tmux', 'claude-opus-5'));

  const bin = nodePath.join(sb, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  // The board sees no session for ghost (the half of the disagreement the board holds): that empty fleet comes from
  // the pane source set in the child below (kosmos#8378). This stub only satisfies the sandbox guard (#1651).
  fs.writeFileSync(nodePath.join(bin, 'tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  const script = `
    const http = require('node:http');
    const create = require(${JSON.stringify(nodePath.join(REPO, 'engine', 'create.js'))});
    // launchd's half of the disagreement, faked at the one seam every
    // launchctl read goes through. Anything that is not the fleet list
    // answers empty, so no probe touches the real launchd.
    // #5445: launchd's arm on any runner but Linux; #5500: a Linux board asks systemctl, answered below.
    if (process.platform !== 'linux') create.setProbePlatformForTests('darwin');
    /* #5500 review 3: with a systemd folder set, linuxjob no longer refuses systemctl on its own in this child (it is
       not a test process), so a call that bypasses create's runner fails closed here and never reaches the host. */
    require(${JSON.stringify(nodePath.join(REPO, 'engine', 'linuxjob.js'))}).setRunnerForTests(() => ({ ok: false, code: 1, stdout: '', because: 'test child: no real systemd' }));
    create.setRunner((file, args) => {
      if (/launchctl$/.test(String(file)) && args && args[0] === 'list') {
        return { ok: true, stdout: ${JSON.stringify(launchctlListStdout)} };
      }
      if (/systemctl$/.test(String(file)) && args && args[1] === 'list-units') {
        return { ok: true, stdout: ${JSON.stringify(systemdActiveUnits || '')} };
      }
      return { ok: true, stdout: '' };
    });
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const srv = app.server || app;
    /* kosmos#8378: the empty fleet through the pane source the Windows board itself uses (status.setPaneSource), not
       the #!/bin/sh tmux above, which Windows cannot run by its shebang (it stays for the sandbox guard, #1651). On
       Windows this still runs the macOS launchd arm (the darwin probe forced above): it shows the roster and ghost-row
       path works on a Windows host, not that a Windows scheduled task gets the could-not-check pill. */
    require(${JSON.stringify(nodePath.join(REPO, 'engine', 'status.js'))}).setPaneSource(() => '');
    srv.listen(0, '127.0.0.1', () => {
      http.get({ host: '127.0.0.1', port: srv.address().port, path: '/api/status' }, (res) => {
        let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => {
          process.stdout.write(s);
          srv.close(); process.exit(0);
        });
      });
    });
  `;
  // jobfix.childArgs: on Windows the board's job questions ask jobfixture's stand-in scheduler, which reads the task
  // written above; without it they reach the runner's real Task Scheduler and pass with no job at all (kosmos#9262)
  const out = execFileSync(process.execPath, [...jobfix.childArgs(), '-e', script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      AGENT_WORKFORCE_DRY_RUN: '1',
      /* kosmos#1651: DRY_RUN stops tmux WRITES; the roster is a READ and only
         TMUX_BIN redirects one, so the whole-sandbox guard now requires it. */
      AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
      AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: launch,
      // #5500: the unit folder jobPathAt wrote to; a sandbox without one refuses every systemd call.
      AGENT_WORKFORCE_SYSTEMD_DIR: nodePath.join(launch, 'systemd', 'user'),
      AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'), // sandboxed whole (#634)
    },
  });
  return JSON.parse(out);
}


/* #5500: what launchd and systemd answer for a job that holds a live process, and for a parked one. */
const RUNNING = ['PID\tStatus\tLabel\n90870\t0\tcom.kosmos.agent.ghost\n', `${require('./engine/linuxjob').unitName('ghost')} loaded active running x\n`];
const PARKED = ['PID\tStatus\tLabel\n-\t0\tcom.kosmos.agent.ghost\n', ''];

test('#668: a job launchd says is running with no visible session says so, instead of claiming stopped', () => {
  const row = ghostRow(boardWithUnseenAgent(...RUNNING), 'running job');
  assert.equal(row.jobRunningUnseen, true,
    'the flag the card branches on is absent, so the pill stays a confident "Not running"');
  assert.equal(row.state, 'unknown',
    'the row still claims stopped about an agent launchd says is running (the #668 inversion)');
  assert.equal(row.stateConfidence, 'none',
    'a state we could not read carries a confidence that says we read it');
  assert.equal(row.running, false, 'there is still no pane to act on, and running answers that');
  assert.match(row.because, /background job is running/,
    'the sentence does not carry launchd\'s half of the disagreement');
  assert.match(row.because, /no session for it is visible/,
    'the sentence does not carry the board\'s half of the disagreement');
  assert.doesNotMatch(row.because, /tmux/i,
    'a terminal word reached a person-facing sentence (Mona Lisa\'s ruling)');
});

/* ── the pill, rendered from the real row ────────────────────────────────
   Same lift-the-renderer shape as web.not-running.test.js, driven by the row
   the route actually fabricates (fixture discipline: the row under test is
   asked for, never written here). STATE_COPY is injected rather than stubbed
   with copied words: the assertion pins that the pill SAYS the page's
   could-not-check label and stops claiming "Not running", not what that
   label's words are -- those belong to the page. */
const page = require('./test-support/page');
const PAGE_SCRIPT = page.scriptOf(fs.readFileSync(nodePath.join(REPO, 'web', 'index.html'), 'utf8'));

function renderOffline(which, a) {
  /* #2863: card() now reaches for dmBadge (the unread-DM bubble), which reads
     the CURRENT global -- lift it like face, and pass CURRENT (null: no agent
     open in this isolated render) as an arg so the eval has both. */
  const fn = new Function('a', 'esc', 'GLYPH', 'PRESSAY', 'STATE_COPY', 'roleLine', 'discTint', 'discInk', 'initials', 'ROLE_TITLES', 'CURRENT',
    `${page.lift(PAGE_SCRIPT, 'agentNeedsAttention')}\n${page.lift(PAGE_SCRIPT, 'face')}\n${page.lift(PAGE_SCRIPT, 'dmBadge')}\n${page.lift(PAGE_SCRIPT, 'rulesBehindLine')}\n${page.lift(PAGE_SCRIPT, 'idleLine')}\n${page.lift(PAGE_SCRIPT, 'offlineNote')}\n${page.lift(PAGE_SCRIPT, 'lrowTask')}\n${page.lift(PAGE_SCRIPT, 'pillTitle')}\n${page.lift(PAGE_SCRIPT, 'pillVh')}\n${page.lift(PAGE_SCRIPT, 'needsTrustSay')}\n${page.lift(PAGE_SCRIPT, which)}\nreturn ${which}(a);`);
  return fn(a, (x) => String(x == null ? '' : x),
    { stopped: '<span class="stop"></span>', unknown: '<span class="qmark">?</span>' },
    { off: 'Not running' },
    { unknown: { label: 'PAGES-OWN-UNKNOWN-WORD' }, stopped: { label: 'Not running' } },
    (x) => x.role || '', () => '#eee', () => '#111', (n) => n[0], null, null);
}

test('#668: the card and the row wear the could-not-check pill, not a confident "Not running"', () => {
  const row = ghostRow(boardWithUnseenAgent(...RUNNING), 'running job');
  assert.ok(row.jobRunningUnseen === true, 'the row is there but not flagged running-unseen; the route half of this fix regressed');
  for (const which of ['card', 'lrow']) {
    const html = renderOffline(which, row);
    assert.ok(html.includes('st-unknown'), which + ' still dresses the pill in the stopped class');
    assert.ok(html.includes('PAGES-OWN-UNKNOWN-WORD'), which + ' does not say the page\'s could-not-check word');
    assert.ok(!html.includes('>Not running<') && !html.includes('Not running.'),
      which + ' still claims "Not running" about an agent launchd says is running');
  }
  /* Control: an ordinary stopped row keeps the pill it always had. */
  // #5658: asserted before it is rendered, so a missing row fails as one rather than as a TypeError in the renderer.
  const parked = ghostRow(boardWithUnseenAgent(...PARKED), 'parked job (control)');
  for (const which of ['card', 'lrow']) {
    const html = renderOffline(which, parked);
    assert.ok(html.includes('st-stopped') && html.includes('Not running'),
      which + ' changed the ordinary stopped pill, which this fix has no business doing');
  }
});

test('#668 control: the same agent with a parked job keeps the plain not-running verdict', () => {
  const row = ghostRow(boardWithUnseenAgent(...PARKED), 'parked job');
  assert.equal(row.jobRunningUnseen, false, 'a parked job was dressed in running-unseen');
  assert.equal(row.state, 'stopped');
  assert.equal(row.stateConfidence, 'structured');
  assert.match(row.because, /nothing on this computer has a session for it/,
    'the ordinary offline sentence changed, which this fix has no business doing');
});
