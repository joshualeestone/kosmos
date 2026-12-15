'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * An agent that is not running still exists, and the board says so (#278).
 *
 * 🛑 THE ROSTER CAME FROM `tmux list-panes`, so an agent with no live pane was
 * not merely unreported, it was absent. Josh's board read "1 Agents" on
 * 2026-08-22 while fifteen more sat in ~/work/workers with their instructions,
 * avatars and history intact, and the Projects tab one click away was correctly
 * saying "4 agents, 4 we cannot see" about the same fleet. Two screens, one
 * app, one moment, opposite answers (Mona Lisa).
 *
 * ⚠️ THE ROW UNDER TEST IS ASKED FOR, NEVER WRITTEN HERE, which is
 * `test-support/fleet`'s rule and it applies with more force to this shape than
 * to any other: it is a row the ROUTE fabricates for an agent no producer has
 * ever seen, so a hand-built copy would be a description of what I meant rather
 * than of what ships. It comes from a real server against a sandboxed store,
 * and it is wrapped in the same strict proxy, so a renderer reading a field the
 * route does not emit throws instead of quietly reading `undefined`.
 */

const test = require('node:test');
const store = require('./engine/store');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = __dirname;
const PAGE = fs.readFileSync(nodePath.join(REPO, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const fleet = require('./test-support/fleet');
const SCRIPT = page.scriptOf(PAGE);

/**
 * A real board, from a real server, against a sandboxed store.
 *
 * ⚠️ THE PANE SOURCE IS A STUB `tmux` ON PATH rather than the machine's own.
 * `engine/status.js` runs a bare `tmux`, so a directory in front of PATH is
 * the honest seam: the server still spawns a process, still parses its
 * output, and still decides. Using the operator's real tmux would make this
 * test depend on which agents happen to be running on the machine.
 *
 * 🔑 `mangle` ADDS ONE UNPARSEABLE LINE beside a good one, which is the state
 * #294 is about: a PARTIAL read. All-unreadable is a different path that
 * refuses before any of this.
 */
const BOARDS = new Map();
function board({ mangle = false } = {}) {
  const key = String(mangle);
  if (BOARDS.has(key)) return BOARDS.get(key);
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-nr-'));
  const profiles = nodePath.join(sb, 'data', store.APP, 'profiles');
  fs.mkdirSync(profiles, { recursive: true });
  fs.mkdirSync(nodePath.join(sb, 'workers', 'ghosty'), { recursive: true });
  fs.writeFileSync(nodePath.join(profiles, 'ghosty.json'),
    JSON.stringify({ role: 'Copywriter', displayName: 'Ghosty' }));
  // kosmos#11188: a stopped agent that came with a marketplace team (this board has no catalogue, so only its key is known)
  fs.mkdirSync(nodePath.join(sb, 'workers', 'teamy'), { recursive: true });
  fs.writeFileSync(nodePath.join(profiles, 'teamy.json'), JSON.stringify({ role: 'Close Lead', displayName: 'Teamy', fromTeam: 'month-end-close' }));

  /* One good line so the read is PARTIAL rather than total, and its session is
     not one of ours, so nothing here is offline merely by being unseen. */
  /* 🔑 BUILT FROM `PANE_COLUMNS` BY KEY, never typed. A hand-written
     tab-separated line maintains its column positions by counting tabs by eye,
     and this suite already caught one that put a pane title in the CLAIM
     column. The lint that forbids it is right, and it caught this fixture. */
  const good = fleet.line({ session: 'runner', title: 'a title' });
  const bad = 'anna_0.0_2.1.237_0___ the line that could not be read';
  const bin = nodePath.join(sb, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  /* kosmos#8378: on Windows the pane lines reach the board through the pane source the Windows board itself uses
     (status.setPaneSource, set in the child below), because a #!/bin/sh tmux cannot run there by its shebang; the same
     text reaches the same parser. The stub tmux is still written, since the sandbox guard requires
     AGENT_WORKFORCE_TMUX_BIN (#1651), and on macOS and Linux it prints the lines, as before. */
  const onWin32 = process.platform === 'win32';
  const paneText = [good].concat(mangle ? [bad] : []).map((l) => l + '\n').join('');
  fs.writeFileSync(nodePath.join(bin, 'tmux'),
    `#!/bin/sh\nprintf '%s\\n' "${good}"${mangle ? ` "${bad}"` : ''}\n`,
    { mode: 0o755 });

  const script = `
    const http = require('node:http');
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const srv = app.server || app;
    ${onWin32 ? `require(${JSON.stringify(nodePath.join(REPO, 'engine', 'status.js'))}).setPaneSource(() => ${JSON.stringify(paneText)});` : ''}
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      http.get({ host: '127.0.0.1', port, path: '/api/status' }, (res) => {
        let s = '';
        res.on('data', (d) => { s += d; });
        res.on('end', () => { process.stdout.write(s); srv.close(); process.exit(0); });
      });
    });
  `;
  const out = execFileSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}${nodePath.delimiter}${process.env.PATH}`,   // kosmos#8378: the platform's separator (';' on Windows)
      AGENT_WORKFORCE_DRY_RUN: '1',
      /* kosmos#1651: DRY_RUN stops tmux WRITES; the roster is a READ and only
         TMUX_BIN redirects one, so the whole-sandbox guard now requires it. */
      AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
      AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: nodePath.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'), // sandboxed whole (#634)
    },
  });
  fs.rmSync(sb, { recursive: true, force: true });
  const parsed = JSON.parse(out);
  BOARDS.set(key, parsed);
  return parsed;
}

function offlineRow({ strict = true } = {}) {
  const row = board().agents.find((a) => a.sessionName === 'ghosty');
  assert.ok(row, 'the route no longer puts a known, not-running agent in the roster');
  return strict ? fleet.strict(row, '/api/status') : row;
}

/**
 * The renderers, with the helpers they reach for.
 *
 * `face` is lifted rather than stubbed: it is the ONE derivation of an agent's
 * picture, shared with the memory ring, and stubbing it would let the two drift
 * apart with these tests still green.
 */
function render(which, a) {
  /* `ROLE_TITLES` is the page's catalogue of role titles, null until the roles
     route answers. Null here so the renderers run the state the board holds on
     its first paint, which is the one these rows are about. */
  /* #2863: card() now reaches for dmBadge (the unread-DM bubble), which itself
     reads the CURRENT global -- lift it like face, and pass CURRENT (null: no
     agent is open in this isolated render) as an arg so the eval has both. */
  const fn = new Function('a', 'esc', 'GLYPH', 'PRESSAY', 'roleLine', 'discTint', 'discInk', 'initials', 'ROLE_TITLES', 'CURRENT',
    `${page.lift(SCRIPT, 'agentNeedsAttention')}\n${page.lift(SCRIPT, 'face')}\n${page.lift(SCRIPT, 'dmBadge')}\n${page.lift(SCRIPT, 'rulesBehindLine')}\n${page.lift(SCRIPT, 'idleLine')}\n${page.lift(SCRIPT, 'offlineNote')}\n${page.lift(SCRIPT, 'lrowTask')}\n${page.lift(SCRIPT, 'pillTitle')}\n${page.lift(SCRIPT, 'pillVh')}\n${page.lift(SCRIPT, 'needsTrustSay')}\n${page.lift(SCRIPT, which)}\nreturn ${which}(a);`);
  return fn(a, (x) => String(x == null ? '' : x), { stopped: '<span class="stop"></span>' },
    { off: 'Not running' }, (x) => x.role || '', () => '#eee', () => '#111', (n) => n[0], null, null);
}

test('the route puts a known, not-running agent in the roster', () => {
  const row = offlineRow();
  assert.equal(row.running, false);
  assert.equal(row.name, 'Ghosty', 'act on the machine name, speak the one the person chose');
  assert.equal(row.role, 'Copywriter', 'the role is a record field and survives a stopped session');
  assert.equal(row.state, 'stopped');
});

test('kosmos#11188: a stopped agent keeps the team it came with; one made alone says it has none', () => {
  const teamy = board().agents.find((a) => a.sessionName === 'teamy');
  assert.ok(teamy && teamy.running === false, 'fixture: the stopped team agent is not on the board');
  assert.deepEqual(teamy.team, { key: 'month-end-close', label: null, look: null });
  assert.equal(offlineRow().team, null);
});

test('the row carries no reading, absent rather than blank or unknown', () => {
  /* ⚠️ The memory and the task do not EXIST for a stopped agent, and the
     transcript holds yesterday's model. "Unknown" would mean we tried and could
     not; there is nothing to try (Mona Lisa's ruling). */
  const raw = offlineRow({ strict: false });
  for (const field of ['context', 'model', 'modelName', 'task']) {
    assert.ok(!(field in raw), `the route emits ${field} for an agent that is not running`);
  }
});

test('the tiles count them apart, and the row closes', () => {
  const body = board();
  assert.equal(body.counts.notRunning, 2);   // ghosty and teamy
  const running = body.agents.filter((a) => a.running !== false).length;
  assert.equal(body.counts.total, running + body.counts.notRunning,
    'the headline total is not what is running plus what is not');
});

test('#3483: the no-image avatar initial is vertically centered on its circle', () => {
  /* face() draws the initial as an SVG <text> inside <circle cx=36 cy=36 r=23>. Josh
     (0.6.88): the letter "sits slightly too high" off a hardcoded y=41 baseline. The fix
     centers it on the circle's own centre with dominant-baseline; the headless render
     measures the letter's bbox centre at exactly 36 (was ~33.5, too high). This pins the
     centering so a revert to the old baseline reds. hasAvatar:false forces the initials
     branch (not the <image> branch). */
  const html = render('card', { ...offlineRow(), hasAvatar: false });
  const text = html.match(/<text[^>]*class="avatar-initials"[^>]*>/);
  assert.ok(text, 'the no-image avatar draws an initials <text>');
  assert.match(text[0], /dominant-baseline="central"/,
    'the initial is centred on its em-box, not floated off a fixed baseline');
  assert.match(text[0], /\by="36"/,
    'the initial centres on the circle centre (cy=36), the vertical-centering #3483 asks for');
  assert.doesNotMatch(text[0], /\by="41"/,
    'the old too-high baseline (#3483: "sits slightly too high") is gone');
});

for (const which of ['card', 'lrow']) {
  test(`${which}: drawn from the record`, () => {
    const html = render(which, offlineRow());
    assert.match(html, /notrunning/);
    assert.match(html, /Ghosty/);
    assert.match(html, /Copywriter/);
    assert.match(html, /Not running/);
  });

  test(`${which}: no memory, no model, no task, and no unknown either`, () => {
    /* ⚠️ NOT EVEN THE DASHED UNKNOWN RING. Drawing the unknown treatment here
       would be the could-not-look versus is-not-there inversion, on the surface
       that distinction was built for. */
    const html = render(which, offlineRow());
    for (const gone of ['membadge', 'class="gu"', 'class="gf', 'amodel', 'unk', 'lbar']) {
      assert.ok(!html.includes(gone), `${which} still draws ${gone} for an agent that is not running`);
    }
  });

  test(`${which}: the cells it cannot answer are ${which === 'card' ? 'absent' : 'empty'}`, () => {
    /* 🛑 THE TWO RENDERERS DIFFER HERE AND THE FIRST VERSION TREATED THEM THE
       SAME, which shipped a real defect. A card is a stack of rows, so a row
       it cannot fill is simply not drawn. A list row is a SEVEN-COLUMN GRID
       (#856 widened this from five: title and model each got their own
       column), so a row supplying fewer children shifts every cell after
       the gap one column right: measured on a real board at five columns,
       `.lstate` sat at left=463 where its neighbours had it at 313, with
       the agent's ROLE landing in the state column and reading as a state
       (Mona Lisa).
       🔑 So the list keeps the board's column rhythm and leaves the cells
       it cannot answer EMPTY. Empty, not a dash and not "no task": a
       stopped agent has no task to not-show. Title is NOT one of the empty
       ones -- a stopped agent's role is a static fact, not a runtime
       reading, and the card shows it too (.ameta, real content). */
    const html = render(which, offlineRow());
    if (which === 'card') {
      for (const gone of ['atask', 'amodel']) {
        assert.ok(!html.includes(gone), `the card still draws ${gone}`);
      }
      return;
    }
    for (const slot of ['lav', 'lname', 'ltitle', 'lstate', 'ltask', 'lmodel', 'lmem']) {
      assert.ok(html.includes(`class="${slot}"`) || html.includes(`class="${slot} `),
        `the list row is missing its ${slot} cell, so every cell after it moves one column`);
    }
    assert.match(html, /<div class="ltitle">[^<]*<\/div>/, 'the title cell should carry the role, a static fact, not be empty');
    assert.match(html, /<div class="ltask"><\/div>/, 'the task cell is not empty');
    assert.match(html, /<div class="lmodel"><\/div>/, 'the model cell is not empty');
    assert.match(html, /<div class="lmem"><\/div>/, 'the memory cell is not empty');
  });

  test(`${which}: reading a field the route does not emit throws`, () => {
    /* 🛑 THE SHIP-BLOCKER THIS CLASS ALREADY PRODUCED. `lrow` read
       `a.context.percent`, which is not on this row, so ONE stopped agent took
       the whole board down to "we cannot read your agents" while every markup
       assertion passed. The strict proxy is what turns that from `undefined`
       into a loud failure here. */
    assert.doesNotThrow(() => render(which, offlineRow()));
  });
}

for (const which of ['card', 'lrow']) {
  test(`${which}: the state pill uses a class the stylesheet actually dresses`, () => {
    /* 🛑 IT DID NOT. The pill shipped as `st-off`, which has no CSS in this file
       at all, so it fell back to the base `.astate`: in dark its border came out
       at 1.27:1 against the card, which is no outline, and in light its text
       rendered at full ink, making the pill on the card we deliberately
       quietened the loudest thing on the board (Mona Lisa, measured).
       🔑 THE ASSERTION IS NOT THE NAME. Pinning `st-stopped` would pass on any
       future rename to another undressed class. What must hold is that whatever
       class the pill wears is one the stylesheet has rules for. */
    const html = render(which, offlineRow());
    const cls = /class="(?:astate|lstate) (st-[a-z-]+)"/.exec(html);
    assert.ok(cls, `${which} no longer puts a state class on its pill`);
    const rules = PAGE.split(`.${cls[1]}`).length - 1;
    assert.ok(rules > 0, `${which} uses .${cls[1]}, which has no rule anywhere in the stylesheet`);
  });
}

test('a partial pane read withholds the offline roster entirely', () => {
  /* 🛑 IT PUBLISHED RUNNING AGENTS AS NOT RUNNING, at the highest confidence
     level this file has. The offline list is built by subtracting the panes
     that PARSED from what is registered, so an agent whose line `readPanes`
     rejected fell through carrying `state: stopped`, `running: false`,
     `stateConfidence: structured` and a `because` saying nothing on this
     computer has a session for it. On a partial read all four are false: the
     agent is running and we could not read its line (Mona Lisa, #294).

     🔑 REACHABLE WITH NOTHING OF OURS BROKEN. `PANE_FORMAT` carries a pane
     title, which is arbitrary text an agent wrote about itself, and the
     mangled `anna_0.0_2.1.237_0___` line that cost Josh an hour this morning
     is exactly that input.

     ⚠️ THE WHOLE LIST IS WITHHELD rather than softened per agent: there is no
     way to tell WHICH missing agent an unreadable line belonged to, so
     subtracting a set known to be incomplete cannot give a trustworthy
     remainder. */
  const body = board();
  assert.ok(body.counts.unreadableLines === 0,
    'this board already has unreadable lines, so the control below proves nothing');
  assert.ok(body.agents.some((a) => a.running === false),
    'the clean board has no offline row, so its disappearance would prove nothing');

  const murky = board({ mangle: true });
  assert.ok(murky.counts.unreadableLines > 0, 'the mangled fixture did not produce an unreadable line');
  assert.deepEqual(murky.agents.filter((a) => a.running === false), [],
    'an agent was published as not running off a roster we know is incomplete');
  /* And zero would be the same claim in another form. */
  assert.equal(murky.counts.notRunning, null);
});

test('on a partial read the headline tiles are marked as floors, never printed as counts (#291)', () => {
  /**
   * `c.total` is what parsed. With an unreadable line in the poll it is at
   * least the count, and the tile printed it exactly as on a clean poll,
   * beside a summary saying agents may be missing; a person believes the
   * number. Ruled on the card: `11+`, not `?`, because this is knowable in
   * part and a `?` would hide a fact we hold. Working and Idle are cut from
   * the same parsed list and carry the same mark (Idle until #6649 removed it).
   */
  const tileCount = new Function(page.lift(SCRIPT, 'tileCount') + '\nreturn tileCount;')();
  assert.equal(tileCount(11, true), '11+');
  assert.equal(tileCount(11, false), '11');
  assert.equal(tileCount(0, true), '0+', 'zero parsed on a partial read is still a floor, not a claim of none');
  for (const bad of [null, undefined, NaN, '11']) assert.equal(tileCount(bad, false), '?', `${String(bad)} rendered as a number`);
  // The three tiles use it, gated on the same fact the summary reads.
  /* #5540: up to the Issue tile's write rather than a fixed 2600 characters, which a third state tile outgrew. */
  const paintFrom = SCRIPT.indexOf("const c = data.counts;");
  const paint = SCRIPT.slice(paintFrom, SCRIPT.indexOf("getElementById('st-attn').textContent", paintFrom));
  assert.ok(paint.length > 0 && paint.includes("getElementById('st-working')"), 'CONTROL: the tile writes were not found');
  assert.match(paint, /const floor = \(c\.unreadableLines \|\| 0\) > 0;/, 'the floor is not derived from unreadableLines');
  /* #369 split the gate: the Agents total floors only on unreadable lines,
     while the state tile (Working; Idle and Waiting went in #6649) also floors on any unknown agent, via `stateFloor`,
     which must itself INCLUDE the partial-read floor or #291 regresses. */
  assert.match(paint, /const stateFloor = floor \|\| unknowns > 0;/,
    'the state tiles\' floor no longer includes the partial-read floor');
  assert.match(paint, new RegExp("getElementById\\('st-agents'\\)\\.textContent =\\s*tileCount\\([^;]*, floor\\)"), 'st-agents is not marked as a floor');
  for (const id of ['st-working']) {
    assert.match(paint, new RegExp("getElementById\\('" + id + "'\\)\\.textContent =\\s*tileCount\\([^;]*, stateFloor\\)"), id + ' is not marked as a floor');
  }
  // And the engine really produces the gate on the mangled fixture (control).
  assert.ok(board({ mangle: true }).counts.unreadableLines > 0, 'the mangled fixture no longer yields an unreadable line, so the gate is untestable');
});

/* kosmos#5957 slice 2: an offline agent is the likeliest to be far behind. The real row from the route (strict) carries
   rulesBehind null, so nothing is said; the same row 13 versions behind says it. #6716 (Josh, 2026-10-20: "i dont want
   to show these messages on these agent tiles"): it is the pill's hover and screen-reader text now, never a line on the
   tile or row. */
/* The sentence on the pill (its title and its visually hidden text), and no sentence slot on the tile or row. */
function onPill(html, text) {
  return html.includes(' title="' + text + '"') && html.includes('<span class="vh">. ' + text + '</span>')
    && !html.includes('class="arules"') && !html.includes('ltask lnote');
}
for (const which of ['card', 'lrow']) {
  test(`#5957 ${which}: a stopped agent far behind says its working rules are behind; the real row (null) says nothing`, () => {
    // Offline: the fact only (the page's update is refused for an agent not in the roster), no 'Open it to update them'.
    const SAID = 'Its working rules are 13 versions behind.';
    assert.ok(!render(which, offlineRow()).includes('working rules'), 'a row with no number drew the sentence');
    const html = render(which, { ...offlineRow({ strict: false }), rulesBehind: 13 });
    assert.ok(html.includes(SAID), `${which} did not draw the sentence: ${html.slice(0, 200)}`);
    assert.ok(onPill(html, SAID), `${which} did not put it on the pill, or drew it on the tile: ${html.slice(0, 400)}`);
    assert.ok(!html.includes('Open it to update'), `${which} promised an update the page would refuse`);
    // Not when launchd says a process may be running (the "could not check" split): the update restarts it.
    // The split branch names its label from the page's STATE_COPY, which render() does not supply: given here only.
    globalThis.STATE_COPY = { unknown: { label: 'Could not check' } };
    let split;
    try { split = render(which, { ...offlineRow({ strict: false }), rulesBehind: 13, jobRunningUnseen: true }); }
    finally { delete globalThis.STATE_COPY; }
    assert.ok(split.includes('Could not check') || split.includes('st-unknown'), `fixture: ${which} did not take the split branch`);
    assert.ok(!split.includes('working rules'), `${which} said it on the could-not-check split`);
  });
}

/* kosmos#5957 slice 3: an agent not run for two weeks says so, after the rules sentence when both apply, and points at
   the Remove on its page (Kosmos removes nothing itself). On the pill since #6716. Not on the could-not-check split. */
for (const which of ['card', 'lrow']) {
  test(`#5957 slice 3 ${which}: a stopped agent idle 23 days says so; the real row (null) says nothing`, () => {
    const IDLE = 'Has not run in 23 days. If it is no longer needed, remove it under AI Settings on its page.';
    assert.ok(!render(which, offlineRow()).includes('Has not run'), 'a row with no number drew the sentence');
    const html = render(which, { ...offlineRow({ strict: false }), idleDays: 23 });
    assert.ok(onPill(html, IDLE), `${which} did not put it on the pill: ${html.slice(0, 400)}`);
    const both = render(which, { ...offlineRow({ strict: false }), idleDays: 23, rulesBehind: 13 });
    assert.ok(onPill(both, 'Its working rules are 13 versions behind. ' + IDLE), `${which} did not join both in order`);
    globalThis.STATE_COPY = { unknown: { label: 'Could not check' } };
    let split;
    try { split = render(which, { ...offlineRow({ strict: false }), idleDays: 23, jobRunningUnseen: true }); }
    finally { delete globalThis.STATE_COPY; }
    assert.ok(split.includes('Could not check') || split.includes('st-unknown'), `fixture: ${which} did not take the split branch`);
    assert.ok(!split.includes('Has not run'), `${which} said it on the could-not-check split`);
  });
}

/* kosmos#5957 slice 3: the idle sentence names where Remove is. If Remove moves to another button, this goes red, so
   the sentence cannot quietly send the person to the wrong place. */
test('#5957 slice 3: Remove opens under the AI Settings button, as the idle sentence says', () => {
  const m = PAGE.match(/const DETAIL_SECTION_PILL = (\{[^}]*\});/);
  assert.ok(m, 'DETAIL_SECTION_PILL not found');
  const pill = Function('return ' + m[1])().remove;
  const btn = PAGE.match(new RegExp('<button type="button" data-go="' + pill + '"[^>]*>[\\s\\S]*?<span class="dnav-lab">([^<]*)</span>'));
  assert.ok(btn, 'no nav button for the remove pill ' + pill);
  assert.equal(btn[1], 'AI Settings');
});
