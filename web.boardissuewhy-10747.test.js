'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10747: pressing the Agents page's Issue tile showed agents that read only "Idle", with nothing saying what was
 * wrong. boardIssueWhyHtml says each reason once, above the agents, with the agents it is true of. Never on a tile
 * (Josh, #6716 and #3729).
 *
 * The page's own functions are lifted and called. Every agent is a real /api/status row with only the fields under test
 * changed, and its reason code is derived by the server's own withCardWords, never typed here.
 * The filter turning the block on and off is docs/browser-checks/render-chip-filters-3423.js (section 6).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-issuewhy-10747-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, withCardWords } = require('./server');
const fleet = require('./test-support/fleet');
const cardlabel = require('./engine/cardlabel');
const { ASKING_GENERIC } = require('./engine/status');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
function slice(startWords) {
  const at = PAGE.indexOf(startWords);
  assert.notEqual(at, -1, `${startWords} is not in the page at all`);
  let depth = 0;
  let i = PAGE.indexOf('{', at);
  for (; i < PAGE.length; i++) {
    if (PAGE[i] === '{') depth++;
    else if (PAGE[i] === '}') { depth--; if (depth === 0) break; }
  }
  return PAGE.slice(at, i + 1) + (startWords.startsWith('const ') ? ';' : '');
}
const PARTS = ['function esc(', 'const PJ_NEEDS_WHY = ', 'function pjSaidWords(', 'function agentNeedsAttention(', 'const BOARD_WHY_MORE = ',
  'const BOARD_WHY_MANY = ', 'function boardWhyOf(', 'function boardWhySaid(', 'function boardIssueWhyHtml('];
// eslint-disable-next-line no-new-func
const page = new Function(PARTS.map(slice).join('\n') + '\nreturn { boardIssueWhyHtml, boardWhyOf, PJ_NEEDS_WHY, BOARD_WHY_MORE, BOARD_WHY_MANY };')();

let ROWS;
test.before(async () => {
  await start(0);
  const board = fleet.install(['ada', 'bob', 'cleo', 'dana'].map((n) => fleet.agent(n, { state: 'idle' })));
  try { ROWS = (await (await fetch(`http://127.0.0.1:${server.address().port}/api/status`)).json()).agents; } finally { board.restore(); }
});
test.after(() => { try { server.close(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const REFUSED = { ownBound: { raised: true, items: [{ cls: 'kosrefused', sinceAt: 1, evidence: 'a permission rule refused its kosmos command', forMs: 60000 }], stale: [] } };
const GAVE_UP = { ownBound: { raised: true, items: [{ cls: 'nudge', sinceAt: 1, evidence: 'x', forMs: 60000 }], stale: [] } };
const row = (session, patch = {}) => {
  const real = ROWS.find((a) => a.sessionName === session);
  assert.ok(real, 'CONTROL: the real row for ' + session + ' is there');
  const { cardWord, cardTone, needsReason, stateProjectName, ...card } = real;
  return withCardWords([{ ...card, ...patch }], [])[0];
};
const rowsIn = (html) => html.split('<div class="pnrow">').slice(1);

test('an agent that needs nobody is not listed, and an empty list draws nothing', () => {
  assert.equal(page.boardIssueWhyHtml([row('ada'), row('bob')]), '');
  assert.equal(page.boardIssueWhyHtml([]), '');
  assert.equal(page.boardIssueWhyHtml(undefined), '');
});

test('the case from the walk: an idle agent whose kosmos command a rule refuses says so, and its name opens it', () => {
  const bob = row('bob', REFUSED);
  assert.equal(bob.state, 'idle', 'CONTROL: its card still reads Idle');
  const html = page.boardIssueWhyHtml([row('ada'), bob]);
  assert.equal(rowsIn(html).length, 1);
  assert.match(html, /A permission rule refused one of its kosmos commands\. If the rule is yours, allow kosmos in its permission settings\./);
  assert.match(html, /data-biw="bob" aria-label="Open [^"]+"/);
  assert.equal(html.includes('data-biw="ada"'), false);
});

test('agents with the same reason share one sentence, said of several; a different reason is its own', () => {
  const html = page.boardIssueWhyHtml([row('ada', REFUSED), row('cleo', GAVE_UP), row('bob', REFUSED)]);
  const groups = rowsIn(html);
  assert.equal(groups.length, 2);
  assert.match(groups[0], /data-biw="ada"[\s\S]*data-biw="bob"/);
  assert.match(groups[0], /A permission rule refused a kosmos command from each of them\./);
  assert.equal(groups[0].includes('data-biw="cleo"'), false);
  assert.match(groups[1], /data-biw="cleo"[\s\S]*Kosmos could not get it going, and stopped trying\./);
});

test('a question is said in the agent\'s own words, and two different questions are two rows', () => {
  const ask = (because) => ({ state: 'needs_you', stateReportedBy: 'agent', because });
  const html = page.boardIssueWhyHtml([row('ada', ask('Which price should I print?')), row('bob', ask('Which day?')), row('cleo', ask('which  day?'))]);
  const groups = rowsIn(html);
  assert.equal(groups.length, 2, 'the same question, spacing and case aside, is said once');
  assert.match(groups[0], /Waiting for your answer: “Which price should I print\?”/);
  assert.match(groups[1], /data-biw="bob"[\s\S]*data-biw="cleo"/);
  // A question with no words of its own, and a wait read off the screen, quote nothing.
  for (const patch of [ask(ASKING_GENERIC), { state: 'needs_you', because: 'its screen says something' }]) {
    const bare = page.boardIssueWhyHtml([row('dana', patch)]);
    assert.match(bare, /Waiting for you/);
    assert.equal(bare.includes('“'), false, bare);
  }
});

test('two long questions that differ only after the cut are two rows, each shown whole; one alone is cut', () => {
  const head = 'q'.repeat(170);
  const ask = (because) => ({ state: 'needs_you', stateReportedBy: 'agent', because });
  const html = page.boardIssueWhyHtml([row('ada', ask(head + ' one')), row('bob', ask(head + ' two'))]);
  assert.equal(rowsIn(html).length, 2);
  assert.ok(html.includes(head + ' one”') && html.includes(head + ' two”'), html);
  assert.ok(page.boardIssueWhyHtml([row('ada', ask(head + ' one'))]).includes('…”'), 'CONTROL: alone it is cut');
});

test('the sentences the project page has no words for are the iPhone Today\'s, word for word', () => {
  const swift = fs.readFileSync(path.join(__dirname, 'ios', 'Kosmos', 'TodayLogic.swift'), 'utf8');
  assert.equal(Object.keys(page.BOARD_WHY_MORE).length, 3);
  for (const [why, words] of Object.entries(page.BOARD_WHY_MORE)) assert.ok(swift.includes(`"${why}": ("${words}"`), why);
});

test('kosmos#11212: the iPhone Today has every reason the project page words, word for word', () => {
  const swift = fs.readFileSync(path.join(__dirname, 'ios', 'Kosmos', 'TodayLogic.swift'), 'utf8');
  assert.ok(page.PJ_NEEDS_WHY.delivery_stall, 'CONTROL: the page words a stalled delivery');
  for (const [why, [words, act]] of Object.entries(page.PJ_NEEDS_WHY)) {
    assert.ok(swift.includes(`"${why}": ("${words}", .${act.toLowerCase()})`), why);
  }
});

test('a stalled delivery has its own words, though the server has no code for it', () => {
  const dana = row('dana', { deliveryStall: { since: 1 } });
  assert.equal(dana.needsReason, 'other', 'CONTROL: the server calls it other');
  assert.match(page.boardIssueWhyHtml([dana]), /Messages sent to it are not getting through\./);
});

test('every reason the server can send has words, for one agent and for several', () => {
  assert.ok(cardlabel.NEEDS_REASONS.length >= 13, 'CONTROL: the list was read');
  for (const why of cardlabel.NEEDS_REASONS) {
    const a = { ...row('ada', REFUSED), needsReason: why }, b = { ...row('bob', REFUSED), needsReason: why };
    assert.equal(page.boardWhyOf(a), why, why + ' has no words on the Agents page');
    const many = page.boardIssueWhyHtml([a, b]);
    assert.equal(/\bits?\b/.test(many.match(/pnwhy">([^<]*)</)[1]), false, why + ' speaks of several agents as "it": ' + many);
    for (const html of [page.boardIssueWhyHtml([a]), many]) {
      assert.equal(html.includes('undefined'), false);
      assert.equal(html.includes(String.fromCharCode(0x2014)), false, 'an em dash reached the person');
    }
  }
  // A code a newer server adds, or none at all, is worded generally and never breaks the page.
  for (const why of ['something_new', 'constructor', undefined]) {
    assert.match(page.boardIssueWhyHtml([{ ...row('ada', REFUSED), needsReason: why }]), /Kosmos needs you to look at it\./);
  }
});

test('the setup guide is never listed, and names and questions are escaped', () => {
  assert.equal(page.boardIssueWhyHtml([{ ...row('ada', REFUSED), isGuide: true }]), '');
  const html = page.boardIssueWhyHtml([{ ...row('ada', { state: 'needs_you', stateReportedBy: 'agent', because: '<img src=x>' }), name: '<b>"x"</b>' }]);
  assert.equal(/<img|<b>/.test(html), false, html);
});

test('nothing about the reason is drawn on a tile or a list row (Josh, #6716 and #3729)', () => {
  for (const fn of ['function card(', 'function lrow(']) assert.equal(/boardWhy|boardIssueWhy|needsReason/.test(slice(fn)), false, fn);
});
