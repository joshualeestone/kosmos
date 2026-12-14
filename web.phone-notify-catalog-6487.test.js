'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)

/**
 * kosmos#6487, its third "done means": the code sends exactly the words docs/phone-notifications.md documents, and a
 * test fails when the two drift. This reads the page's tables and checks them against what this repo's code shows:
 *
 *   - the Wording table (kind, title, body) against web/sw.js notificationFor, the words a browser or Android phone
 *     shows when the coordinator sends no title, and against engine/phonenotify.js KINDS, the kinds a computer sends;
 *   - the "On an iPhone" table against ios/KosmosNotice (which notices the iPhone asks about, and where the agent's
 *     name, the original line and the message go) and engine/phonenotice.js (which events the computer answers).
 *
 * What it cannot reach: the coordinator's own wording (kosmos-relay coordinator/src/push.rs notice_text) lives in
 * another repo, so a change there is not seen here; the iPhone subtitle is built from this page's Wording table, which
 * is what that code is documented to send. The Swift is read as text (no Swift runs on this suite's runner), so the
 * iPhone side is pinned to its whole isAskable body and to the exact, ordered assignments in messageContent. Those are
 * text matches on purpose: a reformat that splits one of those lines fails here, and the fix is to update the
 * pattern, which is cheaper than a guard that a real change slips past. Who a reply counts as (phonenotice replyText) is
 * left to engine/phonenotice's own tests; this one guards the page's words, not that lookup.
 *
 *   node --test web.phone-notify-catalog-6487.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
const DOC = read('docs/phone-notifications.md');
// The page's prose, with every run of whitespace one space, so a sentence is found however the paragraph is wrapped
// (tables are read from DOC itself, line by line).
const PROSE = DOC.replace(/\s+/g, ' ');

/** The rows of the first markdown table under `heading`, as arrays of cell text (backticks kept). */
function tableUnder(heading) {
  const at = DOC.indexOf('\n' + heading + '\n');
  assert.ok(at > -1, 'the page has no "' + heading + '" heading');
  const lines = DOC.slice(at).split('\n');
  const start = lines.findIndex((l) => l.startsWith('|'));
  assert.ok(start > -1, 'no table under "' + heading + '"');
  const rows = [];
  for (let i = start; i < lines.length && lines[i].startsWith('|'); i++) {
    rows.push(lines[i].slice(1, -1).split('|').map((c) => c.trim()));
  }
  assert.ok(/^-+$/.test(rows[1][0]), 'the table under "' + heading + '" has no header rule');
  return { head: rows[0], body: rows.slice(2) };
}

const swSrc = read('web/sw.js');
// eslint-disable-next-line no-new-func
const worker = new Function('self', 'caches', swSrc + '\nreturn { notificationFor };')(
  { addEventListener() {}, location: { origin: 'https://hers.kosmosplus.com', hostname: 'hers.kosmosplus.com' } }, {});
/** What the worker shows for a push carrying `payload` and no title (the words then come from web/sw.js itself). */
const notificationFor = (payload) => worker.notificationFor({ data: { json: () => payload } });

/** `<Agent> needs you` with Agent = 'Ada' -> 'Ada needs you'. Backticks stripped. */
const fill = (template, agent, project) => template.replace(/`/g, '').replace('<Agent>', agent).replace('<Project>', project);

test('#6487: the Wording table names exactly the kinds a computer sends and web/sw.js words', () => {
  const { head, body } = tableUnder('## Wording');
  assert.deepEqual(head, ['Kind', 'Title', 'Body']);
  const docKinds = body.map((r) => r[0]).sort();
  const sent = [...read('engine/phonenotify.js').match(/const KINDS = new Set\(\[([^\]]*)\]\)/)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(docKinds, sent, 'the Wording table and engine/phonenotify.js KINDS list different kinds');
  const worded = [...swSrc.match(/const KIND_HEADLINE = \{([\s\S]*?)\};/)[1].matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1]).sort();
  assert.deepEqual(docKinds, worded, 'the Wording table and web/sw.js KIND_HEADLINE list different kinds');
});

test('#6487: web/sw.js shows each kind with the title and body the Wording table documents', () => {
  for (const [kind, titleT, bodyT] of tableUnder('## Wording').body) {
    const withProject = notificationFor({ kind, agent: 'Ada', project: 'Spring catalogue' });
    assert.equal(withProject.title, fill(titleT, 'Ada', ''), kind + ': title');
    // "`in <Project>`, or no body" (with any trailing note in brackets): the first backticked template is the body.
    const bodyTemplate = (bodyT.match(/`[^`]*`/) || [''])[0];
    assert.ok(bodyTemplate, kind + ': the Body cell has no template');
    assert.equal(withProject.options.body, fill(bodyTemplate, 'Ada', 'Spring catalogue'), kind + ': body with a project');
    assert.match(bodyT, /or no body/, kind + ': the page no longer says there is no body without a project');
    const without = notificationFor({ kind, agent: 'Ada' });
    assert.equal(without.options.body, undefined, kind + ': a notice with no project has no body');
  }
});

test('#6487: an agent with no name is "An agent", as the Wording section says', () => {
  assert.match(PROSE, /An agent with no name is called "An agent"\./);
  assert.equal(notificationFor({ kind: 'needs_you', agent: '' }).title, 'An agent needs you');
});

test('#6487: the iPhone rows ask about exactly the four events the computer answers', () => {
  const { head, body } = tableUnder('## On an iPhone: the message itself');
  assert.deepEqual(head, ['Event', 'Title', 'Subtitle', 'Text', 'Picture']);
  assert.deepEqual(body.map((r) => r[0]), ['An agent needs you (its report)', 'An agent answered you', 'An agent\'s sign-in ends soon', 'An agent posted in a room']);
  // The iPhone asks only about report:/reply:/post:/signin: ids: the WHOLE isAskable body, so a fifth prefix or a dropped one fails.
  const logic = read('ios/KosmosNotice/NoticeLogic.swift');
  const askable = logic.match(/static func isAskable\(id: String\) -> Bool \{([\s\S]*?)\n    \}/);
  assert.ok(askable, 'NoticeLogic.isAskable is gone; update the page');
  assert.equal(askable[1].trim(), 'id.count <= 300 && (id.hasPrefix("report:") || id.hasPrefix("reply:") || id.hasPrefix("post:") || id.hasPrefix("signin:"))',
    'the iPhone asks about other notices now; update the page');
  // The computer answers those two, plus a room post by its own id (kosmos#7032, which the iPhone asks for too); every
  // other kind the board sends an id for is refused.
  const { parseId } = require('./engine/phonenotice');
  const at = '2026-10-23T12:00:00.000Z';
  assert.ok(parseId('report:' + at + ':ada'), 'report: is answered');
  assert.ok(parseId('reply:' + at + ':ada'), 'reply: is answered');
  assert.ok(parseId('post:m12'), 'post:<post id> is answered (kosmos#7032)');
  assert.ok(DOC.includes('`post:<post id>`'), 'the page does not say room posts are answered');
  assert.ok(parseId('signin:' + at + ':ada'), 'signin: is answered (kosmos#10251)');
  assert.ok(DOC.includes('`signin:<end date>:<session>`'), 'the page does not say sign-in notices are answered');
  for (const kind of ['posted', 'ready', 'built', 'crashloop', 'stuckterminal', 'ownbounds', 'post']) {
    assert.equal(parseId(kind + ':' + at + ':ada'), null, kind + ': answered now; update the page');
  }
});

test('#6487: the iPhone shows the agent as the title, the original line as the subtitle and the message as the text', () => {
  const rows = tableUnder('## On an iPhone: the message itself').body;
  for (const r of rows) assert.equal(r[1], '`<Agent>`', r[0] + ': title');
  // The subtitle is the plain notice's own title and body joined by ", " (NotificationService.swift), so it is built
  // from the Wording table here rather than written out twice.
  const wording = Object.fromEntries(tableUnder('## Wording').body.map(([k, t, b]) => [k, { t, b: (b.match(/`[^`]*`/) || [''])[0] }]));
  const joined = (k) => '`' + wording[k].t.replace(/`/g, '') + ', ' + wording[k].b.replace(/`/g, '') + '`';
  assert.equal(rows[0][2], joined('needs_you') + ', or ' + wording.needs_you.t, 'needs-you subtitle');
  assert.equal(rows[1][2], wording.replied.t, 'a reply carries no project, so its subtitle is the title alone');
  // Each of the three is set exactly once in messageContent, in that order, before the words are handed back.
  const svc = read('ios/KosmosNotice/NotificationService.swift');
  const mc = svc.slice(svc.indexOf('static func messageContent('), svc.indexOf('wordsReady(ready)'));
  assert.ok(mc.length > 0, 'NotificationService.messageContent is gone; update the page');
  const sets = [...mc.matchAll(/content\.(title|subtitle|body) = ([^\n]*)/g)].map((m) => m[1] + ' = ' + m[2].trim());
  assert.deepEqual(sets, [
    'subtitle = original.body.isEmpty ? original.title : "\\(original.title), \\(original.body)"',
    'title = words.agent',
    'body = words.text',
    'body = permission.shown',   // kosmos#7017 part 2: a permission request's text (the page's Allow and Deny paragraph)
  ], 'the iPhone words are set differently now; update the page');
  assert.match(DOC, /\*\*Allow and Deny on a permission request \(kosmos#7017 part 2\)\.\*\*/, 'the page does not say how a permission request is shown');
  // "shortened to about 400 characters", by behaviour: the words the computer answers with.
  for (const r of rows) assert.match(r[3], /shortened to about 400 characters/, r[0] + ': text');
  const { shorten } = require('./engine/phonenotice');
  const long = shorten('word '.repeat(400));
  assert.ok(long.length <= 400 && long.length > 300 && long.endsWith('…'), 'the lock-screen cap moved: ' + long.length);
  assert.match(read('engine/phonenotice.js'), /text: shorten\(raw\) \}/, 'wordsFor no longer uses the default cap');
  // "the agent's picture, when it has one": the board names a picture only when the agent has one.
  for (const r of rows) assert.equal(r[4], 'the agent\'s picture, when it has one', r[0] + ': picture');
  assert.match(read('server.js'), /picture = store\.avatarPath\(got\.session\) \? '\/api\/agent\/' \+ encodeURIComponent\(got\.session\) \+ '\/avatar' : null;/,
    'the board names a picture differently now; update the page');
  // The board answers at the route the page names, and its answer carries the picture it computed.
  const server = read('server.js');
  assert.match(server, /if \(pathname === '\/api\/phone\/notice' && req\.method === 'GET'\)/, 'the route moved; update the page');
  assert.match(server, /sendJson\(res, 200, \{ kind: got\.kind, session: got\.session, agent: [^}]*text: got\.text, picture(,| \}\);)/,
    'the answer no longer carries the picture; update the page');
  // "within 18 seconds" for the words over up to three tries (kosmos#11088), "its own 8 seconds" for the picture.
  assert.match(PROSE, /within 18 seconds, the notification shows them/);
  assert.match(PROSE, /up to three tries in those 18 seconds/);
  const logic = read('ios/KosmosNotice/NoticeLogic.swift');
  assert.match(logic, /static let wordsBudget: TimeInterval = 18\n/);
  assert.match(logic, /static let tryWaits: \[TimeInterval\] = \[1, 2\]\n/, 'the page says three tries; the waits are two');
  assert.match(svc, /await fetch\(ask, within: within, maxBytes: PhoneNotice\.maxAnswerBytes\)/);
  assert.match(PROSE, /picture is fetched after the words with its own 8 seconds/);
  assert.match(svc, /await fetch\(r, within: 8,/);
});

test('#6487: a permission request puts the tool and up to 200 characters of the command on the lock screen, as the page warns', () => {
  assert.match(PROSE, /`asking permission to use <tool>`, with `: <command>` when there is one/);
  assert.match(PROSE, /names the tool and the command \(up to 200 characters of it\)/);
  const hook = read('engine/kosmos-report-hook.js');
  assert.match(hook, /const cmd = field\(evt, 'tool_input\.command'\)\.slice\(0, 200\);/, 'the command cap moved; update the page');
  assert.match(hook, /text: 'asking permission to use ' \+ tool \+ \(cmd \? ': ' \+ cmd : ''\)/, 'the permission text changed; update the page');
});

/* #6487 (Splinter, 2026-11-29): the Sent today table also holds what a person can switch and how often a phone buzzes,
   and those used to be prose nobody checked. Each row's switch must be a Settings switch (web/index.html, label then its
   data-kind button), its "on"/"off" the code's default (engine/phonenotify.js KIND_DEFAULTS, and the button's first
   state), its title the Wording title of the kind that switch sends, and its "How often" the code's own rule for that
   kind (routeFor: no window, or per agent or per room, and how many minutes). Every Settings switch is in the table. */
const phonenotify = require('./engine/phonenotify');
const HTML = read('web/index.html');
/** Settings switch label -> { kind, pressed }, read from the phone-notify-kinds section of web/index.html. */
function settingsSwitches() {
  const at = HTML.indexOf('id="phone-notify-kinds"');
  assert.ok(at > -1, 'web/index.html has no phone-notify-kinds section');
  const section = HTML.slice(at, HTML.indexOf('</section>', at));
  const out = new Map();
  const re = /<div>([^<]+?)\s*(?:<p[^>]*>[^<]*<\/p>)?\s*<\/div>\s*<button[^>]*data-kind="([A-Za-z]+)"[^>]*aria-pressed="(true|false)"/g;
  for (let m; (m = re.exec(section));) out.set(m[1].trim(), { kind: m[2], pressed: m[3] === 'true' });
  return out;
}
/** The event shapes that reach each switch, as routeFor sees them. */
function routesBySwitch() {
  const events = [{ kind: 'needs_you', agent: 'a' }, { kind: 'replied', agent: 'a' }, { kind: 'ready', agent: 'a' },
    { kind: 'posted', agent: 'a', namesPerson: true }, { kind: 'posted', agent: 'a', project: 'p', projectId: 'p1' }];
  const out = new Map();
  for (const e of events) {
    const r = phonenotify.routeFor(e);
    assert.ok(r, 'routeFor gave no rule for ' + JSON.stringify(e));
    out.set(r.sw, { kind: e.kind, route: r, perRoom: r.cls !== null && r.key !== e.agent });
  }
  return out;
}
const sentToday = () => tableUnder('## Sent today');
/* kosmos#7212: a delivery stall is a needs_you too (deliverystreak.stallEvent, stall: true), with its own window class in
   routeFor and, on top, at most one push per agent per deliverystreak.PUSH_GAP_MS. */
const STUCK = /\(its messages are stuck\)/;
function stuckRow(row, iTitle, iOften, wording, label, sw) {
  const ds = require('./engine/deliverystreak');
  // A real board card from test-support/fleet (fixture-discipline: never a hand-built one), carrying a stall, as
  // engine/stallpush-7212.test.js builds it.
  const fleet = require('./test-support/fleet');
  const card = { ...fleet.install([fleet.agent('a')]).card('a'), name: 'A', deliveryStall: { since: new Date(Date.now() - 1000).toISOString(), count: 4, lastWhy: 'input' } };
  let ev;
  try { ev = ds.stallEvent(card); } finally { fleet.restore(); }
  assert.ok(ev && ev.stall === true, 'deliverystreak.stallEvent made no stall event');
  assert.equal(row[iTitle], wording.get(ev.kind), 'the stuck-messages row: its title is not the Wording title of ' + ev.kind);
  const stall = phonenotify.routeFor(ev); const plain = phonenotify.routeFor({ kind: ev.kind, agent: 'a' });
  assert.equal(sw.get(label).kind, stall.sw, 'the stuck-messages row names "' + label + '", routeFor sends a stall under ' + stall.sw);
  assert.ok(typeof stall.cls === 'string' && stall.cls && stall.cls !== plain.cls, 'routeFor gives a stall no window, or the plain needs-you one; the page says its own');
  assert.equal(ds.PUSH_GAP_MS, 24 * 60 * 60 * 1000, 'deliverystreak.PUSH_GAP_MS is not a day');
  const w = /^at most once per agent per day \(one more try that day if a push may not have arrived\), one such push every \d+ minutes across all agents, in its own (\d+)-minute window \(see below\)$/.exec(row[iOften]);
  assert.ok(w, 'the stuck-messages row: "' + row[iOften] + '"');
  assert.equal(Number(w[1]) * 60 * 1000, stall.ms, 'the stuck-messages row: routeFor\'s stall window is ' + stall.ms / 60000 + ' minutes');
}
const col = (t, name) => { const i = t.head.indexOf(name); assert.ok(i > -1, 'Sent today has no "' + name + '" column'); return i; };

test('#6487: every Sent today switch is a Settings switch, with the default the code and the button start with', () => {
  const t = sentToday(); const sw = settingsSwitches();
  // Every data-kind button in the section must have been read (a label in markup the reader cannot parse must fail, not
  // drop out), and they must be exactly the kinds the code has defaults for.
  const at = HTML.indexOf('id="phone-notify-kinds"'); const section = HTML.slice(at, HTML.indexOf('</section>', at));
  const buttons = (section.match(/data-kind="[A-Za-z]+"/g) || []).map((x) => x.slice(11, -1)).sort();
  assert.deepEqual([...sw.values()].map((v) => v.kind).sort(), buttons, 'web/index.html has a Settings switch this test could not read');
  assert.deepEqual(buttons, Object.keys(phonenotify.KIND_DEFAULTS).sort(), 'the Settings switches are not exactly KIND_DEFAULTS\' kinds');
  const iSw = col(t, 'Settings switch, default');
  const named = new Set();
  for (const row of t.body) {
    const cell = row[iSw];
    if (/^none\b/.test(cell)) continue;   // the operator's test notice has no switch
    const m = /^(.+), (on|off)$/.exec(cell);
    assert.ok(m, 'Sent today row "' + row[0] + '": switch cell "' + cell + '" is not "<label>, on|off"');
    const s = sw.get(m[1]);
    assert.ok(s, 'Sent today row "' + row[0] + '" names "' + m[1] + '", which is no Settings switch (' + [...sw.keys()].join(' / ') + ')');
    assert.equal(phonenotify.KIND_DEFAULTS[s.kind], m[2] === 'on', '"' + m[1] + '": the page says ' + m[2] + ', KIND_DEFAULTS.' + s.kind + ' says otherwise');
    assert.equal(s.pressed, m[2] === 'on', '"' + m[1] + '": the Settings button starts ' + (s.pressed ? 'on' : 'off') + ', the page says ' + m[2]);
    named.add(m[1]);
  }
  for (const label of sw.keys()) assert.ok(named.has(label), 'Settings switch "' + label + '" is in no Sent today row');
});

test('#6487: each Sent today row has its kind\'s Wording title and the code\'s own "How often"', () => {
  const t = sentToday(); const sw = settingsSwitches(); const routes = routesBySwitch();
  const wording = new Map(tableUnder('## Wording').body.map((r) => [r[0], r[1]]));
  const iSw = col(t, 'Settings switch, default'); const iTitle = col(t, 'Title'); const iOften = col(t, 'How often');
  let checked = 0;
  for (const row of t.body) {
    const m = /^(.+), (on|off)$/.exec(row[iSw]);
    if (!m) continue;
    if (STUCK.test(row[0])) { stuckRow(row, iTitle, iOften, wording, m[1], sw); checked++; continue; }
    const r = routes.get(sw.get(m[1]).kind);
    assert.ok(r, '"' + m[1] + '" (' + sw.get(m[1]).kind + ') is a switch no event reaches in routeFor');
    assert.equal(row[iTitle], wording.get(r.kind), 'Sent today row "' + row[0] + '": its title is not the Wording title of ' + r.kind);
    const often = row[iOften];
    if (r.route.cls === null) {
      assert.match(often, /^every reply$/, 'Sent today row "' + row[0] + '": routeFor has no window for ' + r.kind + ', the page says "' + often + '"');
    } else {
      const w = /^(?:once per episode, and )?at most once per (agent|room) per (\d+) minutes$/.exec(often);
      assert.ok(w, 'Sent today row "' + row[0] + '": "' + often + '" names no "at most once per agent|room per N minutes"');
      assert.equal(w[1], r.perRoom ? 'room' : 'agent', 'Sent today row "' + row[0] + '": the window is per ' + (r.perRoom ? 'room' : 'agent') + ' in routeFor');
      assert.equal(Number(w[2]) * 60 * 1000, r.route.ms, 'Sent today row "' + row[0] + '": routeFor\'s window is ' + r.route.ms / 60000 + ' minutes');
    }
    checked++;
  }
  assert.ok(checked >= 9, 'checked only ' + checked + ' Sent today rows');
  assert.ok(t.body.some((r) => STUCK.test(r[0])), 'Sent today has no row for a delivery stall (deliverystreak.stallEvent sends one)');
});
