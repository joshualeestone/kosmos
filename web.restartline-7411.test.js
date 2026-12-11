'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#7411 step 4: the page's restart line (paintRestartLine and its words), with Mona Lisa's design review: what they
   get and what a restart costs, once; Restart all and Show who on the line; each agent's Restart only in the list; Not
   now. The clicks are covered in docs/browser-checks/render-restart-line-7411.js; the board's side in
   server.restartline-7411.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

// `doing`: what the board says of each agent by name; nobody listed is an agent the board has no card for.
function page(doing = {}, stale = false) {
  // The pill's words, as far as this test needs them; the real stateCopyOf runs in the browser check.
  const stateCopyOf = (c) => ({ label: c.deliveryStall ? 'Messages stuck' : c.reportsMissing ? 'Not reporting' : 'Idle' });
  const slot = { innerHTML: '', dataset: {}, contains: () => false };
  const say = { textContent: '' };
  // The toast's words block, as the page reads it: its child elements' text (b and small; no nested blocks inside).
  slot.querySelector = (sel) => {
    const m = sel === '.utxt' && /<div class="utxt">([\s\S]*?)<\/div>/.exec(slot.innerHTML);
    if (!m) return null;
    const children = [...m[1].matchAll(/<(b|small)[^>]*>([\s\S]*?)<\/\1>/g)].map((c) => ({ textContent: c[2].replace(/<[^>]*>/g, '') }));
    return { children };
  };
  const document = { getElementById: (id) => (id === 'rline-slot' ? slot : id === 'rline-say' ? say : null), activeElement: null };
  const start = PAGE.indexOf('let RLINE = ');
  const end = PAGE.indexOf('\n}\n', PAGE.indexOf('function paintRestartLine()')) + 2;
  assert.ok(start > 0 && end > start, 'the restart line block is not in the page');
  // The page's own esc, as shipped.
  const escAt = PAGE.indexOf('function esc(s) {');
  const esc = new Function(PAGE.slice(escAt, PAGE.indexOf('\n}\n', escAt) + 2) + '\nreturn esc;')();
  // The page's own asSentence (with no cloudWords in this sandbox it uses the words as given).
  const at = PAGE.indexOf('function asSentence(s) {');
  const asSentence = new Function(PAGE.slice(at, PAGE.indexOf('\n}\n', at) + 2) + '\nreturn asSentence;')();
  const api = new Function('document', 'esc', 'rebootFocusAway', 'asSentence', 'boardCardOf', 'agentStateOf', 'boardReadingStale', 'stateCopyOf', PAGE.slice(start, end) + '\nreturn { RLINE, rlineNames, rlineHead, paintRestartLine };')(document, esc, () => {}, asSentence, (n) => doing[n] || null, (c) => (c && c.setAside ? { ...c, state: 'idle' } : c), () => stale, stateCopyOf);
  return { api, slot, say };
}
const agents = (...labels) => labels.map((l) => ({ name: l.toLowerCase(), label: l }));
const fix = (title) => ({ version: '0.7.73', title });

test('#7411: the line says who and what they get, with the right verb for one agent', () => {
  const { api } = page();
  assert.equal(api.rlineHead({ notes: [fix('Hooks fix')], agents: agents('Ada') }), 'Ada gets a fix at the next start: Hooks fix.');
  assert.equal(api.rlineHead({ notes: [fix('Hooks fix')], agents: agents('Ada', 'Kai') }), 'Ada and Kai get a fix at their next start: Hooks fix.');
  assert.equal(api.rlineHead({ notes: [fix('Hooks fix')], agents: agents('Ada', 'Kai', 'Lee') }), 'Ada, Kai and Lee get a fix at their next start: Hooks fix.');
  assert.equal(api.rlineHead({ notes: [fix('A'), fix('B')], agents: agents('Ada', 'Kai', 'Lee', 'Mo', 'Ty') }),
    'Ada, Kai and <button type="button" class="rlmore" data-rl-who aria-expanded="false" aria-controls="rl-who">3 more</button> get 2 fixes at their next start.');
  // Names and titles are escaped.
  assert.equal(api.rlineHead({ notes: [fix('<b>x</b>')], agents: agents('<i>') }), '&lt;i&gt; gets a fix at the next start: &lt;b&gt;x&lt;/b&gt;.');
});

test('#7411: the cost is said once; Restart all, Show who and Not now are on the line; per-agent Restart only in the list', () => {
  const { api, slot } = page();
  api.RLINE.line = { version: '0.7.73', notes: [fix('A'), fix('B')], agents: agents('Ada', 'Kai', 'Lee', 'Mo') };
  api.paintRestartLine();
  const h = slot.innerHTML;
  assert.equal((h.match(/Restarting stops whatever an agent is doing\./g) || []).length, 1);
  assert.match(h, /<small class="rlfix">A\.<\/small><small class="rlfix">B\.<\/small>/, 'two fixes are not listed under the line');
  assert.match(h, /<button type="button" data-rl-all>Restart all<\/button>/);
  assert.match(h, /<button type="button" data-rl-who aria-expanded="false" aria-controls="rl-who">Show who<\/button>/);
  assert.match(h, /<button type="button" class="uprime" data-rl-later>Not now<\/button>/);
  assert.doesNotMatch(h, /data-rl-one/, 'per-agent buttons are on the line before Show who');

  api.RLINE.open = true;
  api.paintRestartLine();
  assert.equal((slot.innerHTML.match(/data-rl-one="/g) || []).length, 4, 'the list does not hold every agent');
  assert.match(slot.innerHTML, /<li class="rlrow"><span>Kai<\/span><button type="button" data-rl-one="kai" aria-label="Restart Kai">Restart<\/button><\/li>/);
  assert.match(slot.innerHTML, /aria-expanded="true" aria-controls="rl-who">Hide who</);
});

test('#7411: one agent gets one button named for it and no list; no line paints nothing', () => {
  const { api, slot } = page();
  api.RLINE.line = { version: '0.7.73', notes: [fix('A')], agents: agents('Ada') };
  api.paintRestartLine();
  assert.match(slot.innerHTML, /data-rl-all>Restart Ada<\/button>/);
  assert.doesNotMatch(slot.innerHTML, /data-rl-who|Restart all/);
  api.RLINE.line = null;
  api.paintRestartLine();
  assert.equal(slot.innerHTML, '');
});

test('#7411: after restarts the wake result is said on the line, or in its place with a close button once the line goes', () => {
  const { api, slot } = page();
  const who = (l) => ({ name: l.toLowerCase(), label: l });
  api.RLINE.woke = { said: [who('Ada')], manual: [who('Kai'), who('Lee')], held: [], missed: [] };
  api.RLINE.line = { version: '0.7.73', notes: [fix('A')], agents: agents('Mo', 'Ty') };
  api.paintRestartLine();
  assert.match(slot.innerHTML, /<small class="rlwoke">Restarted Ada, and said hello to wake them\. Say hello to Kai and Lee to wake them\.<\/small>/);
  api.RLINE.line = null;
  api.paintRestartLine();
  assert.match(slot.innerHTML, /class="utoast rline rldone"/);
  assert.match(slot.innerHTML, /<b>Restarted Ada, and said hello to wake them\. Say hello to Kai and Lee to wake them\.<\/b>/);
  assert.match(slot.innerHTML, /data-rl-close aria-label="Close this notice"/);
  assert.doesNotMatch(slot.innerHTML, /data-rl-all|data-rl-later/, 'Restart buttons are left with nobody to restart');
  api.RLINE.woke = { said: [], manual: [], held: [], missed: [] };
  api.paintRestartLine();
  assert.equal(slot.innerHTML, '', 'nothing left to say still painted a note');
});

test('#7411: a held hello keeps its reason; a failed restart keeps the engine\'s; one agent\'s progress names it', () => {
  const { api, slot } = page();
  api.RLINE.line = null;
  api.RLINE.woke = { said: [], manual: [], held: [{ name: 'kai', label: 'Kai', why: ' It is waiting for an answer on its screen, so Kosmos sent nothing.' }],
    missed: [{ name: 'lee', label: 'Lee', why: 'kosmos could not find its window' }] };
  api.paintRestartLine();
  assert.match(slot.innerHTML, /<b>Say hello to Kai to wake them\. It is waiting for an answer on its screen, so Kosmos sent nothing\. Lee did not restart: Kosmos could not find its window\.<\/b>/);
  api.RLINE.woke = { said: [], manual: [], held: [], missed: [] };
  api.RLINE.line = { version: '0.7.73', notes: [fix('A')], agents: agents('Ada') };
  api.RLINE.progress = { all: true, name: 'ada', text: 'Restarting Ada' };
  api.paintRestartLine();
  assert.match(slot.innerHTML, /data-rl-all aria-disabled="true">Restarting Ada<\/button>/);
  api.RLINE.line = { version: '0.7.73', notes: [fix('A')], agents: agents('Ada', 'Kai') };
  api.RLINE.open = true;
  api.RLINE.progress = { all: false, name: 'kai', text: 'Restarting Kai' };
  api.paintRestartLine();
  assert.match(slot.innerHTML, /data-rl-one="kai" aria-label="Restart Kai" aria-disabled="true">Restarting<\/button>/);
});

test('#7411: the words go to a live region that stays in place; the toast itself is not one', () => {
  const { api, slot, say } = page();
  api.RLINE.line = { version: '0.7.73', notes: [fix('Hooks fix')], agents: agents('Ada') };
  api.paintRestartLine();
  assert.doesNotMatch(slot.innerHTML, /role="status"/, 'the toast is inserted filled, which a reader often does not announce');
  assert.equal(say.textContent, 'Ada gets a fix at the next start: Hooks fix. You do not have to do anything. Restarting stops whatever an agent is doing.');
  api.RLINE.line = null;
  api.paintRestartLine();
  assert.equal(say.textContent, '', 'the live region kept words for a line that has gone');
  assert.match(PAGE, /<div id="rline-say" class="vh" role="status"><\/div>/, 'the live region is not in the page');
});

test('#10843: Restart all is the main button only when every named agent is known to be free; otherwise Not now is', () => {
  const main = (a, b, over = {}, stale = false) => {
    const { api, slot } = page({ ada: { state: a }, ...(b ? { kai: { state: b, ...over } } : {}) }, stale);
    api.RLINE.line = { version: '0.7.73', notes: [fix('A')], agents: agents('Ada', 'Kai') };
    api.RLINE.open = true;
    api.paintRestartLine();
    assert.equal((slot.innerHTML.match(/class="uprime"/g) || []).length, 1, 'there is not exactly one main button');
    return { button: /class="uprime" (data-rl-\w+)/.exec(slot.innerHTML)[1], html: slot.innerHTML };
  };
  assert.equal(main('idle', 'idle').button, 'data-rl-all');
  assert.equal(main('idle', 'working').button, 'data-rl-later');
  assert.equal(main('idle', 'unknown').button, 'data-rl-later', 'an unread agent was taken for free');
  assert.equal(main('idle', null).button, 'data-rl-later', 'an agent the board has not read was taken for free');
  for (const over of [{ reportsMissing: true }, { deliveryStall: {} }, { unsentInput: { since: 'x' } }]) {
    assert.equal(main('idle', 'idle', over).button, 'data-rl-later', JSON.stringify(over) + ' was taken for free');
  }
  assert.equal(main('idle', 'working', { setAside: true }).button, 'data-rl-later', 'a working reading set aside as old was taken for free');
  assert.equal(main('idle', 'idle', {}, true).button, 'data-rl-later', 'an old board reading was taken for now');
  const { html } = main('idle', 'working');
  assert.match(html, /<span>Kai <small>working now<\/small><\/span>/);
  assert.match(html, /<span>Ada<\/span>/);
});

test('#10843: what is wrong until the restart is said, with each fix when there are several', () => {
  const { api, slot } = page();
  const wrong = (t) => ({ ...fix(t), until: 'Until then <b>' + t + '</b> is off.' });
  api.RLINE.line = { version: '0.7.73', notes: [wrong('A')], agents: agents('Ada') };
  api.paintRestartLine();
  assert.match(slot.innerHTML, /<small class="rluntil">Until then &lt;b&gt;A&lt;\/b&gt; is off\.<\/small>/);
  api.RLINE.line = { version: '0.7.73', notes: [wrong('A'), wrong('B')], agents: agents('Ada') };
  api.paintRestartLine();
  assert.match(slot.innerHTML, /<small class="rlfix">B\. Until then &lt;b&gt;B&lt;\/b&gt; is off\.<\/small>/);
});

test('#10843: why a Not now was not recorded stays over a repaint, and an unset one draws nothing', () => {
  const doing = { ada: { state: 'idle' } };
  const { api, slot } = page(doing);
  api.RLINE.line = { version: '0.7.73', notes: [fix('A')], agents: agents('Ada') };
  api.paintRestartLine();
  assert.ok(!slot.innerHTML.includes('rerr'), 'CONTROL: a refusal is drawn with none set');
  api.RLINE.refused = 'Could not <i>write</i>.';
  api.paintRestartLine();
  const before = slot.innerHTML;
  doing.ada = { state: 'working' };   // the next board poll: the main button moves, so the line is drawn again
  api.paintRestartLine();
  assert.notEqual(slot.innerHTML, before, 'the line was not drawn again, so this test proves nothing');
  assert.match(slot.innerHTML, /<small class="rerr">Could not &lt;i&gt;write&lt;\/i&gt;\.<\/small>/);
});
