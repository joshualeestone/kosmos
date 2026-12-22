'use strict';
/**
 * kosmos#8735: Claude Code warns above every new agent's prompt when its CLAUDE.md is over 40,000 characters ("CLAUDE.md is
 * over the 40.0k-char limit ... /memory to free up context"). On a person's first agent that warning is the first thing
 * they see. This makes a REAL agent of every built-in role (dry-run off, every root in this file's sandbox, the community
 * section on as it is by default) and fails when any brief is at or over CEILING (below), so no addition to the
 * working rules can make a brief bigger unnoticed.
 *
 * Counted in characters (code points), not bytes. Claude Code's exact unit is not measured here; at these sizes, with
 * almost no characters outside the basic plane, code points and UTF-16 units differ by a handful.
 *
 * HEADROOM: a brief grows after birth (each project an agent joins adds a line block), so the GOAL is below the limit,
 * not at it: NEW_AGENT_GOAL. The guard is a RATCHET: never raise CEILING. A cut may lower it, but keep room under it for
 * the next added sentence (the MARGIN note below; nothing enforces it): it is the largest brief measured plus that room, not the largest brief.
 * DECIDED (kosmos#8735, closed when this merges): the goal is NOT met, and the briefs stay at this floor. The call is
 * PigeonPete's, under Splinter's 2026-11-23 ruling that a reversible decision is the builder's, not Josh's; it is
 * reversible, and Josh can reopen #8735. After seven slices (pm 58,458 -> 42,440) what is left is Josh's own working
 * rules and safety text, and moving them to a guide read on demand would weaken them, because a guide is read only when
 * an agent thinks to. Five roles stay over Claude Code's 40,000 notice (pm, director, email, productdir, household; the
 * test prints them), and each of those agents opens on that notice. A cut that keeps a rule binding is still welcome:
 * lower CEILING with it, keeping the room.
 * Measured (pm, this file's sandbox path counted as one word): 58,458 on main before #8735; 51,670 after slice 1
 * (the community routine moved to `kosmos community --how`, the quoting, title and Kosmos-security rules kept in the
 * brief as safety text); 48,843 after slice 2 (the task commands for one situation each moved to `kosmos task --how`,
 * with the three per-run rules kept in the brief; measured with the kosmos command path also counted as one fixed path,
 * below); 47,580 after slice 3 item 3 (the Project Manager's daily feedback routine left to the board's daily ask,
 * kosmos#7374); 46,912 after slice 3 item 1 (the person section's answering repeats); 46,305 after the working rules'
 * files section kept only what the Files block does not say; 45,919 after the claim cases moved to `kosmos claim --how`;
 * 45,761 after two cuts in "You do not stop"; 45,382 after cuts in the formatting and reporting sections;
 * 45,054 after the render list and the stop history; 44,103 after the wording pass's first two slices (lines
 * that repeat a rule stated elsewhere in the block); 43,474 after slices 3 and 4 (the render list to `kosmos post --how`);
 * 43,348 after slice 6 (the colleagues block's eleven-minutes anecdote);
 * 42,837 after slice 5 (held, react, moved-to); 42,440 after slice 7 (the PM's new-role steps
 * to `kosmos agent --how`); 42,485 by 12-12 (rules added since); 42,300 after kosmos#11005 (two descriptions in the
 * reaction sections, doctrine 67); 42,390 after kosmos#11182 (the hour rule names `kosmos remind`, doctrine 68);
 * 42,436 after kosmos#11672 (the colleagues block names an FYI task line, in one parenthesis).
 * MARGIN, DECIDED (kosmos#11005): after that cut CEILING was NOT lowered, against the ratchet above, so a sentence added
 * to the working rules had about 200 characters before it failed in the Mac form (110 after kosmos#11182, 64 after
 * kosmos#11672: the next sentence needs a cut beside it); at 15, the next one failed somebody's
 * unrelated change. Measured on PR #11016's CI for one commit: pm 42,300 on a Mac and Linux, 42,402 on Windows, the 102
 * being the Files block's Windows-only attach sentence, now in PLATFORM_DELTA, so all three judge 42,300. A real
 * Windows agent's brief is that 102 longer, so its own room under Claude Code's notice is smaller.
 * The ratchet still holds in the other direction: never raise CEILING. A later cut may lower it, keeping room like this.
 * Every platform counts a brief as its Mac form (PLATFORM_DELTA, below), so one ceiling holds
 * everywhere, Linux CI and Windows included. kosmos#11005: the brief is also BUILT naming one fixed kosmos path, and
 * the sandbox folder is counted as one word in every spelling, or the test fails naming what is left (leftover), so
 * neither the command path nor the sandbox folder moves the figure; any other difference shows on the MEASURED lines. Each run prints it on a MEASURED: line, with the pm brief's size by
 * section, so a Windows figure that differs from Linux's can be traced to its section from the CI log.
 *
 *   node --test engine/create.brief-size-8735.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'brief-size-8735-'));
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = nodePath.join(SANDBOX, 'systemd-user');
process.env.AGENT_WORKFORCE_HOME = nodePath.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'support');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = nodePath.join(SANDBOX, 'config-root');   // as create.switchwords-7445 does
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const create = require('./create');
const roles = require('./roles');
const status = require('./status');
const cb = require('./communityblock');
const projects = require('./projects');
require('../test-support/catalogue-fixture').install(SANDBOX);

/* On a Windows host createAgent takes the win32 arm, which create.setRunner does not guard: without these seams it would
   register a real Scheduled Task and /Run it, and here it never saw an agent start, so every role came back PARTIAL. The
   same block as engine/create.test.js (see its #570 7c-2 note) and create.apostrophe-8784: the /Run arm writes the
   ownership row a real supervisor writes before it spawns, so the create completes as CREATED. */
if (process.platform === 'win32') {
  const win32job = require('./win32job');
  const win32create = require('./win32create');
  const win32sessions = require('./win32sessions');
  let seq = 0;
  win32create.setPark(() => {});
  win32job.setAnchorer(() => ({ ok: true, node: 'C:\\Anchor\\node.exe', boot: 'C:\\Anchor\\supervisor-boot.js' }));
  win32job.setRunner((args) => {
    if (args && args[0] === '/Query') return { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    if (args && args[0] === '/Run') {
      const name = String(args[2] || '').replace(/^.*\\agent-/, '');
      if (name) win32sessions.record('bs-session-' + (++seq), { name, runner: 'claude' });
    }
    return { ok: true, out: '' };
  });
}

const winBin = (posix, exe) => (process.platform === 'win32'
  ? nodePath.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe) : posix);
const BINS = { claudeBin: winBin('/bin/echo', 'where.exe'), tmuxBin: winBin('/bin/echo', 'where.exe') };

const CLAUDE_CODE_LIMIT = 40000;
const NEW_AGENT_GOAL = 36000;   // headroom under the limit for the blocks a brief gains after birth (projects, team)
const CEILING = 42500;          // the ratchet (see above): only ever lowered; #8735 closed at this floor, goal not met
/* Review 3: a brief names its own folders (the Files folder, twice), and this sandbox's path is as long as the host's
   TMPDIR makes it (tools/run-tests.sh adds a kt<pid> folder), so it is counted as one fixed word, not its length: the
   figure is then the same on every host and under every runner. Every spelling (spellingsOf, below), since macOS can
   name a temp folder by its /private path. A real agent's own paths vary by user name the same way and are not what the guard is about. */
/* kosmos#11005: every spelling a computer can give that folder: its real path by node's own walk and by the system's
   (Windows expands a short 8.3 name such as RUNNER~1 only in the second), each with either slash; matched without case on
   Windows, whose paths ignore it. A spelling none of these covers fails the test by name (leftover, below), instead of
   being counted at its full length and moving the figure by however long this computer's temp folder is. */
/* Longest first: a spelling inside a longer one (macOS's /var/... inside /private/var/...) replaced first would leave
   "/private<root>", which leftover() cannot see once the folder's name is gone, and the figure would move silently. */
const longestFirst = (list) => [...new Set(list)].sort((a, b) => b.length - a.length);
const spellingsOf = (p) => {
  const real = [p];
  for (const f of [fs.realpathSync, fs.realpathSync.native]) { try { real.push(f(p)); } catch { /* the other spelling stands */ } }
  // Review 2: also the doubled backslashes of a Windows path written into JSON or a quoted string.
  return longestFirst(real.flatMap((x) => [x, x.split('\\').join('/'), x.split('/').join('\\'), x.split('/').join('\\').split('\\').join('\\\\')]));
};
const SANDBOX_SPELLINGS = spellingsOf(SANDBOX);
const replaceAll = (s, from, to) => s.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), process.platform === 'win32' ? 'gi' : 'g'), () => to);
/* kosmos#8735, CI red on PR #8750: the brief also names the kosmos command by the path engine/clipath.js finds, which in
   a source checkout is <repo>/install/kosmos, six times in the pm brief. That path is as long as the checkout's folder
   (13 characters longer on the CI runner than in a worktree here, so every brief was 78 over there and not here). It is
   counted as one fixed path, the installed form under an ordinary home, so the figure is the same in every checkout and
   close to what a real agent's brief carries. Every spelling, as for the sandbox. */
const CLI_STANDIN = '/Users/person/.local/share/kosmos/bin/kosmos';
/* kosmos#11005: and the brief is BUILT naming that path (clipath's shown seam), not only counted so. On Windows a
   checkout's path has backslashes, so the brief taught the bare word and the swap below had nothing to swap: each of the
   six commands counted 38 characters short, and Windows passed a change Linux CI failed. */
const clipath = require('./clipath');
const CLI = clipath.kosmosCli();
const CLI_SPELLINGS = CLI === 'kosmos' ? [] : spellingsOf(CLI);
const normal = (s) => CLI_SPELLINGS.reduce((acc, p) => replaceAll(acc, p, CLI_STANDIN),
  SANDBOX_SPELLINGS.reduce((acc, p) => replaceAll(acc, p, '<root>'), s));
const chars = (s) => [...normal(s)].length;
/* What of this computer is still in a brief after normal(): the sandbox folder's own name, or the checkout's command
   path, in any spelling. Empty, or the count depends on the computer it ran on. */
const SANDBOX_NAME = nodePath.basename(SANDBOX);
const leftover = (s) => {
  const t = normal(s); const low = process.platform === 'win32' ? t.toLowerCase() : t; const at = [];
  const find = (needle) => { const n = process.platform === 'win32' ? needle.toLowerCase() : needle; const i = low.indexOf(n); if (i >= 0) at.push(t.slice(Math.max(0, i - 60), i + n.length + 20)); };
  find(SANDBOX_NAME);
  // Review 1: the command path itself, not a longer name that starts with it (install/kosmos-report-hook.sh).
  if (CLI !== 'kosmos') {
    const m = new RegExp('install[\\\\/]kosmos(?![\\w.-])', process.platform === 'win32' ? 'i' : '').exec(t);
    if (m) at.push(t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 20));
  }
  return at;
};
/* Review 7: the working rules and the community quoting rule differ by platform (Linux 487 characters shorter, Windows
   longer), so a Mac-measured ceiling went red on a Mac while Linux CI stayed green on the same change. Each brief is
   counted as its Mac form: this platform's platform texts (three, below) swapped for the Mac's by length. So CI and every
   developer judge one figure, and the file can run on Windows too. */
const defaults = require('./defaults');
/* kosmos#5946: the community block's example follows the platform too, so the whole block is swapped, which covers its
   quoting rule as well. */
/* kosmos#11005: and the Files block's attach paragraph, which carries one more sentence on Windows (PowerShell does not
   expand ~): 102 characters, measured as the whole of the Windows-over-Linux difference on PR #11016's CI. */
const dmfiles = require('./dmfiles');
const attachText = (platform) => dmfiles.attachParagraph(platform).join('\n');
const PLATFORM_DELTA = (chars(defaults.blockFor('darwin')) - chars(defaults.blockFor(process.platform)))
  + (chars(cb.blockBody({ platform: 'darwin' })) - chars(cb.blockBody({ platform: process.platform })))
  + (chars(attachText('darwin')) - chars(attachText(process.platform)));

test.beforeEach(() => { status.setPaneSource(() => ''); create.setRunner(() => ({ ok: true, stdout: '' })); create.setDryRun(false); clipath._bareForTest({ shown: CLI_STANDIN }); });
test.afterEach(() => { create.setRunner(null); status.setPaneSource(null); clipath._bareForTest(); });

/* kosmos#11005: the slash and doubled-backslash spellings, and the case rule, are met only on Windows by the real sandbox,
   so they are checked here on every platform with a made-up Windows path (it does not exist, so spellingsOf keeps it as
   given). An 8.3 name's expansion (realpathSync.native) needs a real folder, so only Windows CI exercises that one. */
test('kosmos#11005: a Windows folder\'s slash and doubled-backslash spellings count as one word, case by platform', () => {
  const win = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\brief-size-8735-AbC123';
  const forms = spellingsOf(win);
  for (const want of [win, win.split('\\').join('/'), win.split('\\').join('\\\\')]) assert.ok(forms.includes(want), 'missing spelling: ' + want);
  const text = forms.map((f) => 'Files: ' + f + '\\Files and ' + f + '.').join('\n');
  const out = forms.reduce((acc, f) => replaceAll(acc, f, '<root>'), text);
  assert.doesNotMatch(out, /RUNNER~1|AbC123/i, 'a spelling was not replaced: ' + out);
  assert.equal((out.match(/<root>/g) || []).length, forms.length * 2, 'each occurrence counts once, as one word');
  // Case: a lower-cased spelling is the same folder on Windows (replaced there), and a different one elsewhere (kept).
  const lower = forms.reduce((acc, f) => replaceAll(acc, f, '<root>'), 'see ' + win.toLowerCase());
  if (process.platform === 'win32') assert.equal(lower, 'see <root>');
  else assert.equal(lower, 'see ' + win.toLowerCase());
  // Order: a spelling inside a longer one must be replaced after it (macOS's /var/x inside /private/var/x).
  const nested = longestFirst(['/var/f/brief-size-8735-AbC123', '/private/var/f/brief-size-8735-AbC123']);
  assert.equal(nested.reduce((acc, f) => replaceAll(acc, f, '<root>'), 'at /private/var/f/brief-size-8735-AbC123 now'), 'at <root> now',
    'a shorter spelling replaced first leaves part of the longer one, unseen by leftover()');
});

test('#8735: every built-in role makes an agent whose brief is under the size guard, community section included', () => {
  const sizes = [];
  let made = 0;
  let pmText = null;
  for (const [i, role] of roles.ROLES.entries()) {
    if (!role || typeof role.key !== 'string' || role.menu === false) continue;
    const name = 'size-' + i;
    const out = create.createAgent({ ...BINS, name, role: role.key });
    assert.equal(out.outcome, create.OUTCOME.CREATED, role.key + ': ' + out.because);
    const text = fs.readFileSync(create.instructionFile(name), 'utf8');
    /* review 1: a brief without the community section (the switch off, a policy, a test-seat name) is about 3,800
       characters smaller, so a guard measuring one would pass while every real agent is over. */
    const section = projects.findBlock(text, cb.START, cb.END);
    assert.ok(section && !cb.isStoppedSection(text), role.key + ': the brief measured has no community section, so it is not what a new agent gets');
    assert.ok(text.includes(defaults.blockFor(process.platform)), role.key + ': the brief does not carry the working rules of this platform, so the platform swap is wrong');
    assert.ok(text.includes(attachText(process.platform)), role.key + ': the brief does not carry this platform\'s attach paragraph, so its swap is wrong');
    // One platform's paragraph is a prefix of a longer one, so also: no longer paragraph of another platform is here.
    for (const other of ['darwin', 'linux', 'win32']) {
      if (attachText(other).length > attachText(process.platform).length) assert.ok(!text.includes(attachText(other)), role.key + ': the brief carries the ' + other + ' attach paragraph, not this platform\'s');
    }
    /* kosmos#11005: the brief names the fixed command, and neither the sandbox folder nor the checkout's command path is
       left after normal(), so neither moves the figure. */
    assert.ok(text.includes(CLI_STANDIN), role.key + ': the brief does not name the fixed kosmos path, so the shown seam did not take');
    assert.deepEqual(leftover(text), [], role.key + ': a path of this computer is still in the brief after normal(), so this count is not the same on every computer');
    sizes.push([role.key, chars(text) + PLATFORM_DELTA]);
    if (role.key === 'pm') pmText = normal(text);
    made++;
  }
  assert.ok(made > 100, 'only ' + made + ' roles were made, so this guard covered almost nothing');
  sizes.sort((a, b) => b[1] - a[1]);
  /* kosmos#11005: the pm brief by section (each kosmos:<name> block, and the rest), as counted on this computer before
     the platform swap, so two platforms' logs can be compared section by section. */
  const bySection = {}; let rest = pmText || '';
  for (const m of (pmText || '').matchAll(/<!-- kosmos:([\w-]+):start -->[\s\S]*?<!-- kosmos:\1:end -->/g)) {
    bySection[m[1]] = (bySection[m[1]] || 0) + [...m[0]].length; rest = rest.replace(m[0], '');   // review 2: a repeated section adds
  }
  bySection.rest = [...rest].length;
  // Review 3: these can fail, as a sum of the same spans could not.
  assert.ok(pmText, 'no pm brief was made, so the by-section line measures nothing');
  assert.doesNotMatch(rest, /<!-- kosmos:[\w-]+:(start|end) -->/, 'a section marker is left outside every matched section, so a section is missing from the by-section line');
  console.log('MEASURED: #11005 pm brief by section on ' + process.platform + ' (before the platform swap): ' + JSON.stringify(bySection));
  // Every run says what it measured, so a CI log on another platform records a real figure (review 2).
  /* kosmos#11005: "MEASURED: " first, so tools/windows-tests.js prints it from a passing file too, and every platform's CI
     log carries the figure for one commit (Windows printed nothing for a pass, so its count was never compared). */
  console.log('MEASURED: #8735 brief sizes on ' + process.platform + ' (as their Mac form, delta ' + PLATFORM_DELTA + '), largest five: ' + JSON.stringify(sizes.slice(0, 5)));
  const over = sizes.filter(([, n]) => n >= CEILING);
  assert.deepEqual(over, [], 'new agents\' briefs at or over ' + CEILING + ' characters (the goal is ' + NEW_AGENT_GOAL + '; Claude Code warns at '
    + CLAUDE_CODE_LIMIT + '); largest five: ' + JSON.stringify(sizes.slice(0, 5)));
});
