/* Drive-through of the tasks column: creating and viewing are both PAGES
 * (#206, then #383) with no trap and Escape inert, the typed draft survives
 * Back, the who chip is the status (Mona Lisa's v1 ruling), the door
 * reveals what the column deliberately hides, and the page's close-note
 * names the agent with the blessed wording.
 *
 * Run with the durable playwright runtime:
 *   NODE_PATH=$HOME/work/pw-runtime/node_modules node \
 *     docs/browser-checks/render-tasks.js
 * Sandboxes every root the server writes to AND the tmux it reads: the
 * spawned server gets fake-tmux with the fixture roster below, so nothing
 * in this check can reach a live pane. It once could: a real session was
 * named as the member and every run typed the membership tell into that
 * agent, because sandboxing the store is not sandboxing delivery. */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { touchOn } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch
/* Rendered text, not DOM text (#687): `innerText` honours CSS display and
   visibility, and an element with no box has no rendered text at all, so a
   sentence nobody can see reads as '' here and the assertion fails. */
const shown = async (loc) => ((await loc.boundingBox()) ? loc.innerText() : '');

const REPO = path.resolve(__dirname, '..', '..');
/* Screenshots go to SHOT_DIR or a fresh temp dir, never into the repo (#630):
   they differ byte for byte run to run and dirtied the shared checkout under
   every cut. The path is printed at the end so a person can find them. */
const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-shots-'));
/* A free port, asked of the kernel, never a number (#708): the gate got this
   in #633 and the self-booting checks still carried fixed ports, so two agents
   running the same check collided exactly as before. */
const freePort = () => Number(require('node:child_process').execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"], { encoding: 'utf8' }));
const PORT = freePort();
/* A FIXTURE member, never a live one (#383 review): this check used to name
   a real session here, and every run typed the membership tell into that
   agent's live pane, because sandboxing the store is not sandboxing
   delivery. The spawned server gets the fake tmux below, so the roster is
   this fixture and a send goes nowhere. */
const MEMBER = 'taskmate';

(async () => {
  const roots = {};
  for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) {
    roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-drive-' + k.toLowerCase() + '-'));
  }
  /* The shared builder, not hand-typed tabs: fleet.line() fills every
     column PANE_COLUMNS declares and throws when the engine grows one,
     which is the discipline the hand-typed form silently loses. */
  fs.writeFileSync(roots.DATA + '/fake-panes',
    require('../../test-support/fleet').line({ session: 'taskmate-discord', claim: 'taskmate', title: '\u2733 idle' }) + '\n'
    + require('../../test-support/fleet').line({ session: 'taskmate2-discord', claim: 'taskmate2', title: '\u2733 idle' }) + '\n');
  fs.writeFileSync(roots.DATA + '/fake-sessions', 'taskmate-discord\ntaskmate2-discord\n');
  fs.writeFileSync(roots.DATA + '/fake-screen',
    '\u276f \n  \u23f5\u23f5 bypass permissions on (shift+tab to cycle)\n');
  const srv = spawn('node', ['server.js'], {
    cwd: REPO,
    env: {
      ...process.env,
      PORT: String(PORT),
      AGENT_WORKFORCE_RELEASE_BASE: 'http://127.0.0.1:9/dist',
      AGENT_WORKFORCE_DATA: roots.DATA,
      AGENT_WORKFORCE_WORKERS: roots.WORKERS,
      AGENT_WORKFORCE_LAUNCH: roots.LAUNCH,
      AGENT_WORKFORCE_PROJECTS: roots.PROJECTS,
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
      AGENT_WORKFORCE_FAKE_PANES: roots.DATA + '/fake-panes',
      AGENT_WORKFORCE_FAKE_SESSIONS: roots.DATA + '/fake-sessions',
      AGENT_WORKFORCE_FAKE_SCREEN: roots.DATA + '/fake-screen',
    },
    stdio: 'ignore',
  });
  const die = (msg) => { srv.kill(); console.error('FAIL', msg); process.exit(1); };
  await new Promise((r) => setTimeout(r, 1200));

  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  try {
    await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
    await pastFirstRun(p);

    // A project with one member, made through the real routes; a second bare
    // project exists to bounce through (the door's reveal resets on a
    // project SWITCH, deliberately not on same-project Back-and-return,
    // which follows the page's own round-31 same-project rule).
    const made = await p.evaluate(async (member) => {
      const r = await fetch('/api/projects', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Task Drive' }),
      });
      const body = await r.json();
      await fetch('/api/project/' + body.project.id + '/agent/' + member, {
        method: 'POST', headers: { 'content-type': 'application/json' },
      });
      await fetch('/api/projects', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Elsewhere' }),
      });
      return body.project.id;
    }, MEMBER);
    if (!made) die('could not create the fixture project');

    /* #4896: the member's role as stored is lower case ("project manager", as a role parsed out of an agent's own
       instructions is), so the New task picker must say it as the menu does. Set on the project list GET only;
       the server's own /api/roles supplies the titles. */
    /* #6022: a poll can be in flight when the check closes the browser; inside the try, its late rejection is caught
       (and a real failure mid-check aborts the request, so it fails fast), instead of crashing the check after it passed. */
    await p.route('**/api/projects', async (route) => {
      try {
        if (route.request().method() !== 'GET') return await route.continue();
        const res = await route.fetch();
        let j; try { j = await res.json(); } catch { return await route.fulfill({ response: res }); }
        for (const pr of (j && j.projects) || []) for (const a of pr.agents || []) if (a && a.sessionName === MEMBER) a.role = 'project manager';
        return await route.fulfill({ response: res, json: j });
      } catch { await route.abort().catch(() => {}); }
    });
    // Into the project.
    await p.click('[data-tab="projects"]');
    await p.waitForSelector('#pj-list .pj-row, .pj-item, [data-pj-open]', { timeout: 10000 }).catch(() => { });
    // The list row: click by project name text.
    await p.locator('#pj-list').getByText('Task Drive').first().click();
    await p.waitForSelector('#pj-tasks-field', { state: 'visible', timeout: 10000 });

    /* #2926 (Josh 6.59 QA): before any task exists the column shows its empty-state
       invitation, and it must sit VERTICALLY CENTRED in the box. The old
       `.tk-empty { margin: auto 0 }` relied on margin-bottom:auto to split the free
       space, but `.panel p:last-child { margin-bottom: 0 }` (higher specificity)
       zeroed it, so only the top auto-margin survived and the text bottom-aligned.
       This asserts centring directly: it needs a genuinely taller box (free space,
       the control that makes the test meaningful) and the gap above ~= the gap
       below. On the pre-fix CSS the gap-below was 0 and this fails. */
    await p.waitForSelector('#pj-tasklist .tk-empty', { state: 'visible', timeout: 10000 });
    const emptyGeo = await p.evaluate(() => {
      const list = document.getElementById('pj-tasklist');
      const el = list.querySelector('.tk-empty');
      const lr = list.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      return {
        free: Math.round(lr.height - er.height),
        above: Math.round(er.top - lr.top),
        below: Math.round(lr.bottom - er.bottom),
      };
    });
    if (emptyGeo.free < 20) die('the empty Tasks box is not taller than its text, so centring cannot be verified (#2926): ' + JSON.stringify(emptyGeo));
    if (Math.abs(emptyGeo.above - emptyGeo.below) > 8) die('the empty Tasks invitation is not vertically centred (#2926): ' + JSON.stringify(emptyGeo));

    // The new-task PAGE (#383): + navigates, nothing pops over the project.
    await p.click('#pj-newtask');
    /* #766: New task is a dialog over the project page again. */
    await p.waitForSelector('#nt-modal', { state: 'visible' });
    if (!(await p.isVisible('#pj-one-view'))) die('the project view left the screen under the new-task dialog');
    /* kosmos#5956: the dialog has two hints now; this one is Who is on it's, so it is found next to that field. */
    const hint = await p.evaluate(() => { const h = document.querySelector('#nt-who ~ .fhint'); return h && h.getBoundingClientRect().height > 0 ? h.innerText.trim() : ''; });
    const doneHint = await p.evaluate(() => { const h = document.getElementById('nt-done-hint'); return h && h.getBoundingClientRect().height > 0 ? h.innerText.trim() : ''; });
    if (doneHint !== 'Needed to create the task. The agent checks its work against this.') die('#5956: the done-when hint is not shown: ' + JSON.stringify(doneHint));
    // #4896: the role in the menu's words. Precondition (review 2): the page's own project list holds the role in
    // lower case, as the route set it, so a pass below is the picker's doing and not a role that arrived capitalised.
    const stored = await p.evaluate((m) => { for (const pr of PROJECTS) for (const a of pr.agents || []) if (a && a.sessionName === m) return a.role; return null; }, MEMBER);
    if (stored !== 'project manager') die('#4896 precondition: the page does not hold the lower-case role the route set: ' + JSON.stringify(stored));
    const whoOpt = await p.evaluate((m) => { const o = [...document.querySelectorAll('#nt-who option')].find((x) => x.value === m); return o ? o.textContent : null; }, MEMBER);
    if (!whoOpt || !/ · /.test(whoOpt)) die('#4896 precondition: the member option carries no role, so the case check proves nothing: ' + JSON.stringify(whoOpt));
    if (!/ · Project Manager$/.test(whoOpt)) die('#4896: the New task picker shows the role as stored, not as the menu says it: ' + JSON.stringify(whoOpt));
    if (hint !== 'You can give it to somebody later.') die('the default-to-nobody hint drifted: ' + hint);
    if (!(await p.locator('#nt-go').isDisabled())) die('Create task is live with no sentence');
    await p.screenshot({ path: path.join(OUT, 'tasks-new-page.png') });

    /* kosmos#5956: New task grew a field. On a short phone window its box scrolls inside the backdrop, so the top
       stays on screen and Create can be reached; then the window goes back to the size this check runs at. */
    const wasSize = p.viewportSize();
    const phoneTouchOff = await touchOn(p);   // kosmos#9783: a phone is narrow AND touch since #9608
    await p.setViewportSize({ width: 375, height: 560 });
    const fit = await p.evaluate(() => {
      const box = document.querySelector('#nt-modal .rm-box');
      const r = box.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, vh: window.innerHeight, scrolls: box.scrollHeight > box.clientHeight + 1 };
    });
    if (fit.top < 0 || fit.bottom > fit.vh + 1) die('#5956: New task runs off a 375x560 window: ' + JSON.stringify(fit));
    if (!fit.scrolls) die('#5956 precondition: at 375x560 New task should need to scroll, or this arm proves nothing: ' + JSON.stringify(fit));
    await p.locator('#nt-go').scrollIntoViewIfNeeded();
    const goIn = await p.evaluate(() => { const r = document.getElementById('nt-go').getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; });
    if (!goIn) die('#5956: Create task cannot be scrolled into view on a 375x560 window');
    await phoneTouchOff();
    await p.setViewportSize(wasSize);

    // A page does not trap and does not dismiss: Escape leaves it standing,
    // and typed words survive Back to the same project.
    await p.keyboard.press('Escape');
    if (await p.isVisible('#nt-modal')) die('Escape did not leave the dialog (#766)');
    await p.click('#pj-newtask');
    await p.waitForSelector('#nt-modal', { state: 'visible' });
    await p.fill('#nt-what', 'held across Back');
    await p.selectOption('#nt-who', MEMBER);
    await p.click('#nt-back');
    await p.waitForSelector('#pj-one-view', { state: 'visible' });
    await p.click('#pj-newtask');
    const held = await p.inputValue('#nt-what');
    if (held !== 'held across Back') die('Back ate the typed draft: "' + held + '"');
    const heldWho = await p.inputValue('#nt-who');
    if (heldWho !== MEMBER) die('Back ate the chosen assignee: "' + heldWho + '"');
    await p.fill('#nt-what', '');
    await p.selectOption('#nt-who', '');

    // Create one task given to the member, one given to nobody.
    await p.fill('#nt-what', 'Rewrite the handoff checklist');
    /* kosmos#5956: Create stays down until how you will know it is done is filled too, in a real browser. */
    if (!(await p.locator('#nt-go').isDisabled())) die('#5956: Create task is live with no done-when');
    await p.fill('#nt-done', 'It fits on one page');
    if (await p.locator('#nt-go').isDisabled()) die('#5956: Create task stayed down with both filled');
    await p.fill('#nt-detail', 'The old one mentions the removed billing screen.');
    await p.selectOption('#nt-who', MEMBER);
    await p.click('#nt-go');
    await p.waitForSelector('.tkcard', { timeout: 10000 });
    await p.click('#pj-newtask');
    // A clean open (the last create cleared the draft) must NOT resurrect
    // the previous task's assignee: this second task is the unassigned one,
    // and the door assertion below only exists if it stays unassigned.
    const who2 = await p.inputValue('#nt-who');
    if (who2 !== '') die('a clean open resurrected the previous assignee: "' + who2 + '"');
    await p.fill('#nt-what', 'Check it against the live flow');
    await p.fill('#nt-done', 'Every step matches');   // kosmos#5956
    await p.click('#nt-go');
    await p.waitForSelector('.tkcard >> nth=1', { timeout: 10000 });

    /* kosmos#1009 INVERTED THIS BLOCK, and the inversion is the fix rather than
       a broken check. The column used to require `assigned > 0`, so the
       unassigned task sat behind the door and this asserted exactly that. On a
       first run EVERY task is unassigned, so a new person met an empty Tasks
       column above a link counting the tasks they had just made. The column is
       headed TASKS and now shows every OPEN task. */
    const cards = await p.locator('.tkcard').count();
    if (cards !== 2) die('the column shows ' + cards + ' cards; both open tasks belong in it now');
    /* 🛑 #1382 INVERTED THIS, the same way #1009 inverted the block above it, and
       for a reason that supersedes rather than contradicts the old assertion.
       WHAT THIS LINE WAS ACTUALLY PROTECTING: Josh's original report was a door
       showing a COUNT that contradicted the column above it. With nothing
       finished there was nothing behind the door, so a door reading "(3)" over
       an empty or complete column stated two different things at once. Hiding
       the door removed the contradiction by removing one of the two numbers.
       WHY IT IS NOT THE RIGHT GUARD ANY MORE: the door no longer opens a
       reveal-in-place of THIS project's hidden rows. It opens a screen spanning
       EVERY project, so it must not be unreachable from a project that happens
       to have nothing hidden, which is the normal state of a new project. And
       it carries NO count at all now, because a per-project number beside a
       global destination could only ever disagree with its own destination.
       ⇒ THE CONTRADICTION IS GONE BY CONSTRUCTION, not by hiding. Two numbers
       cannot disagree if there is one. So this asserts the property Josh's
       report was actually about, which is strictly stronger than the old line:
       the door is REACHABLE, and it carries NO NUMBER to disagree with the
       column. The old assertion could only ever be satisfied by the door being
       absent; this one is satisfied only by the door being present and mute. */
    if (await p.locator('#pj-alltasks').isHidden()) {
      die('the all-tasks door is hidden, so a project with nothing finished cannot reach the every-project screen');
    }
    const doorText = (await shown(p.locator('#pj-alltasks'))).trim();
    if (/\d/.test(doorText)) {
      die('the door carries a number again ("' + doorText + '"), which can disagree with the column above it and with the Tasks view it opens');
    }
    /* #3172 (Josh, 2026-09-16): the column sorts NEWEST task on top. "Check it
       against the live flow" (task 2, unassigned) was created AFTER "Rewrite the
       handoff checklist" (task 1, assigned), so newest-first puts task 2 at nth(0)
       and task 1 at nth(1) -- the reverse of creation order. Assert the order
       directly (the newer title is on top), then the who-chips by their new
       positions. */
    const firstTitle = (await shown(p.locator('.tkcard').nth(0).locator('.tkcard-t'))).trim();
    if (!/Check it against the live flow/.test(firstTitle)) die('#3172: the newest task is not on top: ' + firstTitle);
    /* ⚠️ `.nth(N)`, NOT A BARE `.tkcard-who` (#1009): the column holds both open
       tasks, so a bare locator is a strict-mode violation. nth(0) is the newer
       unassigned task, nth(1) the older assigned one. */
    const nobody = (await shown(p.locator('.tkcard').nth(0).locator('.tkcard-who'))).trim();
    if (nobody !== 'Nobody yet') die('the newest (unassigned) card state word: ' + nobody);
    const chip = (await shown(p.locator('.tkcard').nth(1).locator('.tkcard-who'))).trim();
    if (!chip.includes(MEMBER)) die('the assigned card who chip does not name the member: ' + chip);
    await p.screenshot({ path: path.join(OUT, 'tasks-column.png') });

    // THE JOIN: the assignee reports holding "task 1" in the taught
    // spelling; the card grows the pack's says-line and the dialog's note
    // leads with it. Before the report, no card carries the line (claimed
    // false and could-not-read both render nothing).
    if ((await p.locator('.tksay').count()) !== 0) die('a says-line rendered before any report');
    await p.evaluate(async (member) => {
      const r = await fetch('/api/agent/' + member + '/commitments', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ commitments: [{ what: 'On task 1: the handoff checklist rewrite' }] }),
      });
      if (!r.ok) throw new Error('report failed ' + r.status);
    }, MEMBER);
    await p.waitForSelector('.tksay', { timeout: 15000 });
    const say = (await shown(p.locator('.tksay'))).trim();
    if (!/says it is on this/.test(say)) die('says-line text: ' + say);
    if ((await p.locator('.tksay').count()) !== 1) die('the says-line leaked onto unclaimed cards');

    // The view PAGE (#206): meta, the blessed close-note naming the agent.
    /* #3172: click the ASSIGNED task explicitly, not `.first()`. Newest-first
       ordering now puts the unassigned task 2 on top, but the close-note assertion
       below is about task 1 (the one the member reported holding), so target the
       card carrying the says-line rather than a column position. */
    await p.locator('.tkcard').filter({ has: p.locator('.tksay') }).first().click();
    await p.waitForSelector('#pj-task-view', { state: 'visible' });
    /* #768 THREE-COLUMN REFLOW: the task page takes the project page's room shape --
       three columns (who is on it / conversation / this task), not the old two-column
       form. These pin the spec's falsifiable lines (monalisa-task-page-spec.md). */
    if (!(await p.locator('#pj-task-view .tk3').isVisible())) die('the #768 three-column task layout (.tk3) is missing');
    const cols = await p.locator('#pj-task-view .tk3 > .pjcol').count();
    if (cols !== 3) die('the task page should have three columns; it has ' + cols);
    // The recorded activity (the conversation so far) lives IN the middle column now,
    // not in a full-width section below the two columns.
    if ((await p.locator('.tkconvcol #tk-activity').count()) !== 1) die('the activity list is not inside the middle Conversation column');
    // #768: the composer is a real input + Send in the middle column (it was an
    // inert placeholder before the write path existed).
    if (!(await p.locator('.tkconvcol .tkcompose #tk-say').isVisible())) die('the middle-column composer input (#tk-say) is missing');
    if (!(await p.locator('.tkconvcol .tkcompose #tk-say-go').isVisible())) die('the middle-column composer Send button (#tk-say-go) is missing');
    /* #768 two-way: the composer note states the message reaches the assigned agents
       (it was "not sent to an agent yet" while the composer was record-only). Pin the
       rendered copy so the promise the page makes stays true to what the route does. */
    const composeNote = (await shown(p.locator('.tkconvcol .tkcompose-note'))).replace(/\s+/g, ' ').trim();
    if (!/sent to the agents assigned to the task/.test(composeNote)) die('the composer note no longer says the message is sent to the assigned agents: ' + composeNote);
    // Spec line 5: nothing on the task page says "member". The noun is parts.
    const viewText = (await shown(p.locator('#pj-task-view'))).toLowerCase();
    if (/\bmembers?\b/.test(viewText)) die('the task page says "member"; #768 is parts, not a membership feature: ' + viewText.slice(0, 200));
    // #992: the task-conversation reveal button lives in this view. Assert it
    // renders and is visible here -- render-fields.js only visits the initial
    // screen, so this is the assertion that covers the button's presence at
    // step-3b. Its route + fail-soft behaviour are covered separately by the
    // server.projects.test.js task-chats-reveal test.
    if (!(await p.locator('#tk-chats-reveal').isVisible())) die('the #992 task-conversation reveal button is missing from the task view');
    /* #768/#992: the task's activity renders IN the app, not only behind the
       folder-reveal button. This task was just created through the UI, so a
       'created' event is recorded; the list fetches it async on open, so wait
       for the row rather than reading an empty box, then assert the creation
       shows. `shown` honours visibility, so a rendered-but-invisible list fails. */
    await p.waitForSelector('#tk-activity .tkact', { timeout: 10000 });
    const acts = (await shown(p.locator('#tk-activity'))).replace(/\s+/g, ' ').trim();
    if (!/Created/.test(acts)) die('the task activity list does not show the creation event: ' + acts);
    /* #768: the due-date field is on the task page, settable in place. Fill it,
       which fires the change handler; it POSTs, reloads, and repaints from the
       SERVER's stored value, so a persisted 2026-12-25 proves the whole round trip
       (route + engine + repaint), and the due-set event shows in the activity. */
    if (!(await p.locator('#tk-due').isVisible())) die('the #768 due-date field is missing from the task view');
    await p.fill('#tk-due', '2026-12-25');
    await p.waitForFunction(() => { const el = document.getElementById('tk-due'); return el && el.value === '2026-12-25'; }, null, { timeout: 10000 })
      .catch(() => {});
    const dueVal = await p.$eval('#tk-due', (el) => el.value);
    if (dueVal !== '2026-12-25') die('the due date did not persist on the task page after save+reload: ' + dueVal);
    await p.waitForFunction(() => /Due date set/.test((document.getElementById('tk-activity') || {}).innerText || ''), null, { timeout: 10000 })
      .catch(() => {});
    const acts2 = (await shown(p.locator('#tk-activity'))).replace(/\s+/g, ' ').trim();
    if (!/Due date set to 2026-12-25/.test(acts2)) die('the due-set event did not show in the activity: ' + acts2);
    const note = (await shown(p.locator('#tk-note'))).replace(/\s+/g, ' ').trim();
    if (!note.startsWith(MEMBER + ' says it is on this. Marking it done closes it here. It does not stop ')
        || !note.includes(MEMBER)) die('the joined close-note drifted: ' + note);
    /* #768: the composer records a message that shows in the activity. Type,
       Send, and wait for the exact text to appear -- this proves the whole round
       trip (POST /message -> tasks.say -> taskchat -> the /activity read -> render).
       A distinctive string so the match cannot be a pre-existing phrase. */
    const SAID = 'checked the changelog draft ' + Date.now();
    await p.fill('#tk-say', SAID);
    await p.click('#tk-say-go');
    await p.waitForFunction((t) => ((document.getElementById('tk-activity') || {}).innerText || '').includes(t), SAID, { timeout: 10000 })
      .catch(() => {});
    const acts3 = (await shown(p.locator('#tk-activity'))).replace(/\s+/g, ' ').trim();
    if (!acts3.includes(SAID)) die('the composer message did not show in the activity: ' + acts3);
    // The input clears on a successful send.
    const sayVal = await p.$eval('#tk-say', (el) => el.value);
    if (sayVal !== '') die('the composer did not clear after sending: ' + sayVal);
    /* #8731: one unbroken token (a long path, a URL with a query) must wrap inside its activity row, not run off the
       page. A 300-character token is wider than the activity list at this viewport, so two failures are both caught:
       text spilling out of a row that kept its width (row scrollWidth), and a row that grew to fit the token (the
       row's right edge past the list's, or the list itself scrolling sideways). */
    const LONG = 'https://example.invalid/' + 'x'.repeat(300) + '?q=' + Date.now();
    await p.fill('#tk-say', LONG);
    await p.click('#tk-say-go');
    await p.waitForFunction((t) => ((document.getElementById('tk-activity') || {}).innerText || '').includes(t), LONG, { timeout: 10000 })
      .catch(() => {});
    const longRow = await p.$$eval('#tk-activity .tkact-what', (els, t) => {
      const el = els.find((e) => e.innerText.includes(t));
      if (!el) return null;
      const list = document.getElementById('tk-activity');
      return { scrollW: el.scrollWidth, clientW: el.clientWidth, right: el.getBoundingClientRect().right,
        listRight: list.getBoundingClientRect().right, listScrollW: list.scrollWidth, listClientW: list.clientWidth };
    }, LONG);
    if (!longRow) die('#8731: the message with a long token did not show in the activity');
    if (longRow.scrollW > longRow.clientW + 1 || longRow.right > longRow.listRight + 1 || longRow.listScrollW > longRow.listClientW + 1) {
      die('#8731: an activity row does not wrap a long unbroken token: ' + JSON.stringify(longRow));
    }
    await p.screenshot({ path: path.join(OUT, 'tasks-view-page.png') });

    /* Mark as done, come back, and the done task is BEHIND THE DOOR.
       ⚠️ THIS BLOCK USED TO ASSERT THE OPPOSITE, and it passed for a reason
       that had nothing to do with what it claimed. It said "the reveal is
       still on ... so the done card stays visible, and the door stays hidden
       because everything is showing". MEASURED at this exact step: the reveal
       is OFF (`TK_SHOW_ALL === false`), and it always was. The done card was
       on screen because `joinTaskClaims` returned tasks with no `progress`, so
       the column's filter excluded nothing -- which looks identical to a
       reveal that is on, and is why nobody caught it.
       Now that the payload carries `progress` (kosmos#1009, engine/projects.js)
       the column holds the open task alone and the done task is reachable only
       through the door, which is what the block below the project-switch has
       always asserted. This one now agrees with it instead of contradicting it.
       📌 #1382 REMOVED THE DOOR'S COUNT, so this block no longer reads a number
       off it. What it needs is that finishing a task does not STRAND that task:
       the column drops it, so the door must still be there to reach it. The
       count was one way to show that and it was never the claim. */
    await p.click('#tk-done');
    /* A page is not dismissed by succeeding (#206's own ruling): it stays,
       repainted; the button flips to Reopen. Back is the navigation. */
    await p.waitForFunction(() => { const b = document.getElementById('tk-done'); return b.getBoundingClientRect().height > 0 && b.innerText.trim() === 'Reopen'; }, null, { timeout: 10000 });
    await p.click('#tk-back');
    await p.waitForSelector('#pj-one-view', { state: 'visible', timeout: 10000 });
    await p.waitForSelector('#pj-alltasks', { state: 'visible', timeout: 10000 });
    if ((await p.locator('.tkcard').count()) !== 1) die('the column should hold the one OPEN task once the other is done');
    if ((await p.locator('.tkcard.closed').count()) !== 0) die('a done task is still sitting in the column');
    /* 🛑 THIS PINNED `View all tasks (2)` UNTIL #1382, and it is the same
       supersession as the block above rather than a second defect. The count is
       gone because the door now opens a screen spanning EVERY project, so a
       per-project number beside it could only ever disagree with its own
       destination (#1346).
       WHAT THIS STEP ACTUALLY CARES ABOUT: the task just marked done LEAVES the
       column, so if the door went with it that task would be unreachable from
       this screen. The number was evidence of reachability, never the thing
       itself. So this asserts reachability directly, and that the door stays
       mute, which the old form could not have caught either way. */
    const doorDone = (await shown(p.locator('#pj-alltasks'))).trim();
    if (!doorDone) die('the door is gone after finishing a task, so the done task is unreachable from this screen');
    if (/\d/.test(doorDone)) die('the door carries a number again ("' + doorDone + '"), which can disagree with the column and with the Tasks view it opens');
    // And with the reveal OFF, the done card is behind the door. The reveal
    // survives same-project Back-and-return by design, so the reset needs a
    // real project SWITCH: bounce through Elsewhere and come back.
    await p.click('.tab[data-tab="projects"]');
    await p.locator('#pj-list').getByText('Elsewhere').first().click();
    await p.waitForSelector('#pj-tasks-field', { state: 'visible', timeout: 10000 });
    await p.click('.tab[data-tab="projects"]');
    await p.locator('#pj-list').getByText('Task Drive').first().click();
    await p.waitForSelector('#pj-tasks-field', { state: 'visible', timeout: 10000 });
    /* kosmos#1009: the UNASSIGNED open task now belongs in the fresh column;
       only the DONE one is behind the door. This asserted 0 when unassigned
       tasks were hidden too. */
    if ((await p.locator('.tkcard').count()) !== 1) die('the fresh column should hold exactly the one open task');
    if ((await p.locator('.tkcard.closed').count()) !== 0) die('a done task sits in the fresh column instead of behind the door');
    /* Third and last of the counted-door pins that #1382 supersedes. This one
       was the most redundant of the three even before the count went away: the
       two lines BELOW click the door and assert the done card is actually
       behind it, which proves reachability directly rather than inferring it
       from a number. So the number is replaced with the mute check and the
       real claim is left where it already was. */
    const doorAfter = (await shown(p.locator('#pj-alltasks'))).trim();
    if (!doorAfter) die('the door is gone after switching back, so the done task cannot be reached from this project');
    if (/\d/.test(doorAfter)) die('the door carries a number again ("' + doorAfter + '"), which can disagree with the column and with the Tasks view it opens');
    /* WAIT FOR THE DESTINATION. Until #1382 this door was a reveal IN PLACE, so
       the rows it exposed were already in the DOM and an immediate query was
       correct. It now NAVIGATES to a view that fetches its own rows, so the
       same immediate query races the load and reports the done task missing
       when it is merely not there yet. The behaviour changed underneath a check
       that was right about the old one. */
    /* #3703: the door opens the Tasks view scoped to this project (one list screen); finished
       work is in its Completed fold (#3949; it was Closed), folded by default, so open the fold to reach it. */
    await p.click('#pj-alltasks');
    await p.waitForFunction(() => !document.getElementById('panel-tasks').hidden
      && document.querySelectorAll('#tsk-groups .tsk-row').length > 0, null, { timeout: 10000 });
    const fold = p.locator('#tsk-groups .tsk-fold');
    if (!(await fold.count())) die('the done task is not behind the door (the Tasks view has no Completed fold)');
    if (!(await fold.evaluate((d) => d.open))) await p.click('#tsk-groups .tsk-fold summary');
    const doneCard = p.locator('#tsk-groups .tsk-fold .tsk-row .tl').first();
    if (!(await doneCard.count())) die('the done task is not behind the door');
    await doneCard.click();
    await p.waitForSelector('#pj-task-view', { state: 'visible' });
    if ((await shown(p.locator('#tk-done'))).trim() !== 'Reopen') die('a done task does not offer Reopen');
    if (!(await p.locator('#tk-note').isHidden())) die('the close-note shows on a done task');
    await p.click('#tk-done');
    // An absence wait: DOM text is the stricter read here, hidden text included.
    await p.waitForFunction(() => document.getElementById('tk-done').textContent.trim() !== 'Reopen', null, { timeout: 10000 });

    /* #3172 THE CAP CRUX. The column shows only the first five (TK_COLUMN_MAX),
       so newest-first is only correct if the sort runs BEFORE the slice. Two
       tasks cannot prove that (the cap is a no-op under five). Make a fresh
       project with SIX tasks via the API and assert the column shows the newest
       five (6..2), newest on top, with the OLDEST (task 1) hidden behind the
       door. If the sort ran after the slice this shows tasks 5..1 and task 1
       would be present -- which is exactly the bug this asserts against. */
    const capId = await p.evaluate(async () => {
      const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Sort Cap Check' }) });
      const b = await r.json();
      for (let i = 1; i <= 6; i++) {
        await fetch('/api/project/' + b.project.id + '/tasks', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sentence: 'Sort task ' + i }) });
      }
      return b.project.id;
    });
    if (!capId) die('#3172: could not create the cap-test project');
    await p.click('.tab[data-tab="projects"]');
    await p.locator('#pj-list').getByText('Sort Cap Check').first().click();
    await p.waitForSelector('#pj-one-view', { state: 'visible' });
    await p.waitForSelector('#pj-tasklist .tkcard', { timeout: 10000 });
    const capCards = await p.locator('#pj-tasklist .tkcard').count();
    if (capCards !== 5) die('#3172: the column should cap at five, shows ' + capCards);
    const capTitles = await p.locator('#pj-tasklist .tkcard .tkcard-t').allInnerTexts();
    if (!/Sort task 6\b/.test(capTitles[0] || '')) die('#3172: the newest task (6) is not on top: ' + JSON.stringify(capTitles));
    if (capTitles.some((t) => /Sort task 1\b/.test(t))) die('#3172: the OLDEST task (1) is shown, so the sort ran AFTER the slice: ' + JSON.stringify(capTitles));

    /* #6501: a task marked built says so on its card ("Task 6 (built)") rather than reading as unfinished work, and a
       task beside it that is not built keeps its plain label (the CONTROL). Marked from this page, as the person. */
    const marked = await p.evaluate(async (id) => {
      const r = await fetch('/api/project/' + id + '/task/6/built', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      return r.status;
    }, capId);
    if (marked !== 200) die('#6501: could not mark task 6 built from the page (status ' + marked + ')');
    await p.waitForFunction(() => [...document.querySelectorAll('#pj-tasklist .tkcard-n')].some((e) => /\(built\)/.test(e.textContent)), null, { timeout: 15000 })
      .catch(() => {});
    const builtCards = await p.evaluate(() => [...document.querySelectorAll('#pj-tasklist .tkcard')].map((c) => ({
      n: (c.querySelector('.tkcard-n') || {}).textContent || '', t: (c.querySelector('.tkcard-t') || {}).textContent || '', all: c.innerText })));
    const six = builtCards.find((c) => /Sort task 6\b/.test(c.t));
    const five = builtCards.find((c) => /Sort task 5\b/.test(c.t));
    if (!six || six.n !== 'Task 6 (built)') die('#6501: the built task\'s label does not say built: ' + JSON.stringify(six));
    if (!five || five.n !== 'Task 5' || /built/i.test(five.all)) die('#6501 CONTROL: a task not built reads as built: ' + JSON.stringify(five));

    /* kosmos#8137: a task with two agents says who has finished and who has not, on the Tasks tab row and on its page;
       a task with one agent says nothing. From the real server and a real part closed, with rendered text (shown). */
    const left = await p.evaluate(async (member) => {
      const json = { 'content-type': 'application/json' };
      const r = await fetch('/api/projects', { method: 'POST', headers: json, body: JSON.stringify({ name: 'Who Is Left Check' }) });
      const id = (await r.json()).project.id;
      for (const m of [member, 'taskmate2']) await fetch('/api/project/' + id + '/agent/' + m, { method: 'POST', headers: json, body: '{}' });
      const post = (u, b) => fetch('/api/project/' + id + u, { method: 'POST', headers: json, body: JSON.stringify(b) });
      await post('/tasks', { sentence: 'Two agents on it', who: member });
      const made = await (await post('/task/1/parts', { sentence: 'The second half', who: 'taskmate2' })).json();
      await post('/tasks', { sentence: 'One agent on it', who: member });
      const row = (await (await fetch('/api/tasks?project=' + id)).json()).tasks.find((t) => t.number === 1);
      return { id, made, row };
    }, MEMBER);
    const wl = left.row && left.row.whoIsLeft;
    if (!wl || wl.left.length !== 2 || wl.finished.length !== 0) die('#8137 FIXTURE: the task has not two agents on it: ' + JSON.stringify(left).slice(0, 400));
    await p.evaluate(async ({ id }) => {
      await fetch('/api/project/' + id + '/task/1/part/1/close', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    }, left);
    const openTasksTab = async () => {
      // The project's own door (openProjectTasks, what #pj-alltasks calls): the Tasks tab itself stays hidden under 25 tasks.
      await p.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle' });
      await pastFirstRun(p);
      await p.evaluate((id) => openProjectTasks(id), left.id);
      await p.waitForFunction(() => !document.getElementById('panel-tasks').hidden && /Two agents on it/.test(document.getElementById('tsk-groups').innerText), null, { timeout: 15000 });
    };
    await openTasksTab();
    const twoRow = p.locator('#tsk-groups .tsk-row', { hasText: 'Two agents on it' }).first();
    const tabWords = await shown(twoRow);
    if (!/Reported finished: taskmate\.\s*Still to finish: taskmate2\./.test(tabWords)) die('#8137: the Tasks tab row does not say who is left: ' + JSON.stringify(tabWords));
    await p.screenshot({ path: path.join(OUT, 'whoisleft-tasks-tab.png') });
    const oneRow = await shown(p.locator('#tsk-groups .tsk-row', { hasText: 'One agent on it' }).first());
    if (!oneRow || /Still to finish|Reported finished/.test(oneRow)) die('#8137 CONTROL: a task with one agent shows the line, or is missing: ' + JSON.stringify(oneRow));
    await twoRow.locator('.tl').first().click();
    await p.locator('#tk-wholeft-row').waitFor({ state: 'visible', timeout: 15000 });
    const pageWords = await shown(p.locator('#tk-wholeft'));
    if (!/^Reported finished: taskmate\. Still to finish: taskmate2\.$/.test(pageWords)) die('#8137: the task page does not say who is left: ' + JSON.stringify(pageWords));
    await p.screenshot({ path: path.join(OUT, 'whoisleft-task-page.png') });
    await openTasksTab();
    await p.locator('#tsk-groups .tsk-row', { hasText: 'One agent on it' }).first().locator('.tl').first().click();
    await p.waitForFunction(() => /One agent on it/.test(document.getElementById('tk-title').innerText), null, { timeout: 15000 });
    await p.locator('#tk-state').waitFor({ state: 'visible', timeout: 15000 });
    if (await p.locator('#tk-wholeft-row').isVisible()) die('#8137 CONTROL: a task page with one agent shows the line');
    /* The project column: the list most people see, since the Tasks tab stays hidden under 25 tasks. */
    await p.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'networkidle' });
    await pastFirstRun(p);
    await p.click('.tab[data-tab="projects"]');
    await p.locator('#pj-list').getByText('Who Is Left Check').first().click();
    await p.waitForSelector('#pj-one-view', { state: 'visible' });
    await p.waitForFunction(() => /Two agents on it/.test((document.getElementById('pj-tasklist') || {}).innerText || ''), null, { timeout: 15000 });
    const colWho = await shown(p.locator('#pj-tasklist .tkcard', { hasText: 'Two agents on it' }).first());
    if (!/Reported finished: taskmate\.\s*Still to finish: taskmate2\./.test(colWho)) die('#8137: the project column does not say who is left: ' + JSON.stringify(colWho));
    const colOne = await shown(p.locator('#pj-tasklist .tkcard', { hasText: 'One agent on it' }).first());
    if (!colOne || /Still to finish/.test(colOne)) die('#8137 CONTROL: a one-agent card in the column shows the line, or is missing: ' + JSON.stringify(colOne));
    await p.screenshot({ path: path.join(OUT, 'whoisleft-project-column.png') });

    if (errs.length) die('page errors: ' + errs.join(' | '));
    console.log('TASKS DRIVE OK: empty-box invitation centred (#2926), creation and view both pages (no trap, Escape inert, draft survives Back), column/door split, chip-is-status, THE JOIN (report -> says-line -> joined note, nothing before the report), done and reopen round trip, #3172 newest-first cap (6 tasks -> newest five, oldest hidden), #8137 who is left on the row, the page and the column, fixture tmux only, 0 page errors; shots in ' + OUT);
  } finally {
    await b.close();
    srv.kill();
  }
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
