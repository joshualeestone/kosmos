'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #3861 part 2: subtasks on the screen. The nesting rule (taskNest, shared by the Tasks view and
 * the project column) and the Tasks row, lifted REAL from web/index.html, fed rows from the REAL
 * engine (allTasks for the Tasks view, joinTaskClaims for the project page), so a field the engine
 * stops sending fails here rather than rendering as a plain row.
 *
 *   node --test web.subtasks-3861.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-subtasks-web-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');
const tasks = require('./engine/tasks');
const projects = require('./engine/projects');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const GROUPS = SCRIPT.match(/const TSK_GROUPS = \[[\s\S]*?\n\];/)[0];
const taskNest = new Function(page.liftAll(SCRIPT, ['taskNest']) + '\nreturn taskNest;')();
const tskKey = (t) => t.projectId + '#' + t.number;
const parentKey = (t) => (t.parent == null ? null : t.projectId + '#' + t.parent);

const p = projects.create({ name: 'Launch' });
tasks.create(p.id, { sentence: 'Plan the week' });                 // 1
tasks.create(p.id, { sentence: 'Book the venue', parent: 1 });     // 2
tasks.create(p.id, { sentence: 'Invitations', parent: 1 });        // 3
tasks.create(p.id, { sentence: 'Paper stock', parent: 3 });        // 4
tasks.create(p.id, { sentence: 'Order paper', parent: 4 });        // 5
tasks.create(p.id, { sentence: 'Loose task' });                    // 6
tasks.close(p.id, 2);
const rows = () => tasks.allTasks().filter((t) => t.projectId === p.id);

test('a family nests under its parent, two levels drawn, deeper ones at the second and named', () => {
  const out = taskNest(rows(), tskKey, parentKey, null);
  const at = Object.fromEntries(out.map((x) => [x.t.number, x]));
  assert.equal(at[1].depth, 0); assert.equal(at[1].kids, 2); assert.equal(at[1].crumb, false);
  assert.equal(at[3].depth, 1); assert.equal(at[3].crumb, false, 'the indent already says what 3 is part of');
  assert.equal(at[4].depth, 2); assert.equal(at[4].crumb, false);
  assert.equal(at[5].depth, 2); assert.equal(at[5].crumb, true, 'the third level is drawn at the second, so it must name its parent');
  assert.equal(at[6].depth, 0); assert.equal(at[6].crumb, false, 'a task that stands alone says nothing');
  // Every descendant follows its parent.
  const order = out.map((x) => x.t.number);
  for (const [child, parent] of [[2, 1], [3, 1], [4, 3], [5, 4]]) assert.ok(order.indexOf(child) > order.indexOf(parent), child + ' before its parent ' + parent);
});

test('a child whose parent is not in the list stays where the list put it and names its parent', () => {
  const open = rows().filter((t) => t.number !== 1);   // the parent filtered out (another group, a search)
  const out = taskNest(open, tskKey, parentKey, null);
  const at = Object.fromEntries(out.map((x) => [x.t.number, x]));
  assert.equal(at[3].depth, 0); assert.equal(at[3].crumb, true);
  assert.equal(at[2].depth, 0); assert.equal(at[2].crumb, true);
  assert.equal(out.length, open.length, 'no row is lost');
});

test('a folded parent leaves its whole family out, and only its family', () => {
  const out = taskNest(rows(), tskKey, parentKey, new Set([p.id + '#3']));
  const order = out.map((x) => x.t.number).sort();
  assert.deepEqual(order, [1, 2, 3, 6]);
  assert.equal(out.find((x) => x.t.number === 3).kids, 1, 'the folded parent still knows it has a subtask to show');
});

test('a row that is somehow never reached is still drawn (no loop can strand it)', () => {
  const a = { projectId: 'x', number: 1, parent: 2 };
  const b = { projectId: 'x', number: 2, parent: 1 };
  const out = taskNest([a, b], tskKey, parentKey, null);
  assert.equal(out.length, 2);
});

test('the project page rows carry the same tree facts as the Tasks view rows', () => {
  const joined = projects.joinTaskClaims(projects.readAll().find((x) => x.id === p.id).tasks, projects.readAll(), [], [], { name: 'Launch', id: p.id });
  const by = Object.fromEntries(joined.map((t) => [t.number, t]));
  const view = Object.fromEntries(rows().map((t) => [t.number, t]));
  for (const n of [1, 2, 3, 4, 5, 6]) {
    assert.equal(by[n].parent, view[n].parent, 'parent of ' + n);
    assert.equal(by[n].parentSentence, view[n].parentSentence, 'parentSentence of ' + n);
    assert.deepEqual(by[n].subtasks, view[n].subtasks, 'subtasks of ' + n);
  }
  assert.deepEqual(by[1].subtasks, { done: 1, built: 0, held: 0, unrun: 0, total: 2 });
});

const rowHtml = (t, at, sel) => new Function('TSK', 'LAST', 'esc', 'agoWords', 'tskKey', 'claimNotReported', 'tskAgentName',
  GROUPS + '\n' + page.liftAll(SCRIPT, ['pjChainText', 'pjChainSpoken', 'tskChainOf', 'tskRow']) + '\nreturn tskRow;')(
  { sel: new Set(), by: 'status', fold: sel || new Set() }, [], (s) => String(s), () => 'just now', tskKey, () => '', (s) => s)(t, at);

test('a parent row carries its chip; with its family in the list the chip is the fold toggle', () => {
  const one = rows().find((t) => t.number === 1);
  const withKids = rowHtml(one, { depth: 0, crumb: false, kids: 2 });
  assert.match(withKids, /<button type="button" class="tsk-chip" data-fold="[^"]+#1" aria-expanded="true" aria-label="1 of 2 subtasks done\. Hide them"/);
  assert.match(withKids, />1\/2<\/button>/);
  const folded = rowHtml(one, { depth: 0, crumb: false, kids: 2 }, new Set([p.id + '#1']));
  assert.match(folded, /aria-expanded="false" aria-label="1 of 2 subtasks done\. Show them"/);
  const alone = rowHtml(one, { depth: 0, crumb: false, kids: 0 });
  assert.doesNotMatch(alone, /data-fold/);
  assert.match(alone, /<span class="tsk-chip" title="1 of 2 subtasks done"><span>1\/2<span class="vh"> subtasks done<\/span><\/span><\/span>/);
  assert.doesNotMatch(alone, /<span[^>]*aria-label/, 'no aria-label on a plain span: the words are in the chip');
  assert.doesNotMatch(withKids, /all subtasks done/, 'one subtask is still open');
});

/* kosmos#8140: held subtasks are said apart from the ones not done, in the chip's words, its label and its title. */
test('kosmos#8140: a parent row says how many of its subtasks are on hold, apart from not done', () => {
  const one = Object.assign({}, rows().find((t) => t.number === 1), { subtasks: { done: 0, built: 0, held: 3, total: 4 } });
  const alone = rowHtml(one, { depth: 0, crumb: false, kids: 0 });
  assert.match(alone, /<span class="tsk-chip" title="0 of 4 subtasks done, 3 on hold"><span>0\/4<span class="vh"> subtasks done<\/span>, 3 on hold<\/span><\/span>/);
  assert.doesNotMatch(alone, /on hold<span class="vh"> subtasks done/, 'a screen reader would hear "3 on hold subtasks done"');
  const withKids = rowHtml(one, { depth: 0, crumb: false, kids: 4 });
  assert.match(withKids, /aria-label="0 of 4 subtasks done, 3 on hold\. Hide them"/);
  assert.match(withKids, />0\/4, 3 on hold<\/button>/);
  const none = rowHtml(Object.assign({}, one, { subtasks: { done: 0, built: 0, held: 0, total: 4 } }), { depth: 0, crumb: false, kids: 0 });
  assert.doesNotMatch(none, /on hold/, 'CONTROL: nothing held, nothing said');
  const old = rowHtml(Object.assign({}, one, { subtasks: { done: 0, built: 0, total: 4 } }), { depth: 0, crumb: false, kids: 0 });
  assert.doesNotMatch(old, /on hold|NaN|undefined/, 'an answer from an older board (no held) says nothing about holds');
});

test('every subtask closed and the parent open: "all subtasks done" and Close it; a nested row is indented', () => {
  const q = projects.create({ name: 'Kit' });
  tasks.create(q.id, { sentence: 'Press kit' });
  tasks.create(q.id, { sentence: 'Logo', parent: 1 });
  tasks.close(q.id, 2);
  const kit = tasks.allTasks().filter((t) => t.projectId === q.id);
  const parent = Object.assign({}, kit.find((t) => t.number === 1), { state: 'nobody' });
  assert.match(rowHtml(parent, { depth: 0, crumb: false, kids: 0 }), /<span>all subtasks done<\/span><button type="button" data-close-parent="[^"]+#1">Close it<\/button>/);
  assert.doesNotMatch(rowHtml(Object.assign({}, parent, { state: 'closed' }), { depth: 0, crumb: false, kids: 0 }), /all subtasks done/, 'a closed parent is not offered Close');
  const child = kit.find((t) => t.number === 2);
  const crumbed = rowHtml(child, { depth: 1, crumb: true, kids: 0 });
  assert.match(crumbed, /class="tsk-row d1"/);
  assert.match(crumbed, /<span class="tsk-part">Part of #1 Press kit<\/span>/);
  assert.doesNotMatch(rowHtml(child, { depth: 1, crumb: false, kids: 0 }), /tsk-part/);
});

test('kosmos#5956: every subtask closed or built, some only built: "all subtasks built, ready for you to check", no Close', () => {
  const base = { projectId: 'pp', projectName: 'P', number: 1, sentence: 'Launch', state: 'nobody' };
  const ready = rowHtml(Object.assign({}, base, { subtasks: { done: 1, built: 1, total: 2 } }), { depth: 0, crumb: false, kids: 0 });
  assert.match(ready, /<span>all subtasks built, ready for you to check<\/span>/);
  assert.doesNotMatch(ready, /data-close-parent/, 'a built subtask is still open, so the parent is not offered Close');
  assert.doesNotMatch(rowHtml(Object.assign({}, base, { subtasks: { done: 0, built: 1, total: 2 } }), { depth: 0, crumb: false, kids: 0 }),
    /all subtasks built/, 'CONTROL: one subtask is neither closed nor built');
  assert.doesNotMatch(rowHtml(Object.assign({}, base, { state: 'closed', subtasks: { done: 1, built: 1, total: 2 } }), { depth: 0, crumb: false, kids: 0 }),
    /all subtasks built/, 'a closed parent says nothing');
  assert.match(rowHtml(Object.assign({}, base, { subtasks: { done: 2, built: 0, total: 2 } }), { depth: 0, crumb: false, kids: 0 }),
    /all subtasks done<\/span><button/, 'all closed keeps today\'s line and Close');
});

const PAGE_HTML_5956 = require('node:fs').readFileSync(require('node:path').join(__dirname, 'web', 'index.html'), 'utf8');
test('kosmos#5956: the task page marks a built subtask Built and says when every subtask is closed or built', () => {
  const els = { 'tk-subs': { innerHTML: '' }, 'tk-subs-done': { hidden: true }, 'tk-subs-built': { hidden: true }, 'tk-partof-row': { hidden: true }, 'tk-partof': { textContent: '', dataset: {} } };
  const project = { tasks: [
    { number: 1, sentence: 'Launch', parent: null, progress: { closed: false } },
    { number: 2, sentence: 'Copy', parent: 1, progress: { closed: false }, builtAt: '2026-10-12T15:00:00Z' },
    { number: 3, sentence: 'Photos', parent: 1, progress: { closed: true } },
  ] };
  new Function('document', 'esc', 'p', 't', page.liftAll(SCRIPT, ['tkPaintSubtasks']) + '\n; tkPaintSubtasks(p, t, false);')(
    { getElementById: (id) => els[id] || null }, ESC, project, project.tasks[0]);
  assert.match(els['tk-subs'].innerHTML, /data-sub="2">[\s\S]*?<span class="tksub-s">Built<\/span>/);
  assert.equal(els['tk-subs-built'].hidden, false);
  assert.match(PAGE_HTML_5956, /<p class="dhint tksubs-done" id="tk-subs-built" hidden><span id="tk-subs-built-say">All subtasks are built\. Check each one first\.<\/span><button class="linkish" type="button" id="tk-subs-closeall">Close them and this task<\/button><\/p>/);   // kosmos#6501
  assert.equal(els['tk-subs-done'].hidden, true, 'not every subtask is closed');
  // kosmos#6501 review 1: the roll-up's press is live again only after the reload, so a second press reads the new state.
  const rollup = PAGE_HTML_5956.slice(PAGE_HTML_5956.indexOf("getElementById('tk-subs-closeall').addEventListener"));
  const handler = rollup.slice(0, rollup.indexOf('\n});\n'));
  assert.ok(handler.indexOf('await pjReload()') > 0 && handler.indexOf('btn.disabled = false') > handler.indexOf('await pjReload()'),
    'the roll-up press must be re-enabled only after the reload');
  project.tasks[1].builtAt = undefined;
  new Function('document', 'esc', 'p', 't', page.liftAll(SCRIPT, ['tkPaintSubtasks']) + '\n; tkPaintSubtasks(p, t, false);')(
    { getElementById: (id) => els[id] || null }, ESC, project, project.tasks[0]);
  assert.equal(els['tk-subs-built'].hidden, true, 'CONTROL: an open, unbuilt subtask hides it');
  project.tasks[1].builtAt = '2026-10-12T15:00:00Z';
  project.tasks[1].onHold = true;
  new Function('document', 'esc', 'p', 't', page.liftAll(SCRIPT, ['tkPaintSubtasks']) + '\n; tkPaintSubtasks(p, t, false);')(
    { getElementById: (id) => els[id] || null }, ESC, project, project.tasks[0]);
  assert.equal(els['tk-subs-built'].hidden, true, 'review 1: a held subtask is not counted as built');
  assert.doesNotMatch(els['tk-subs'].innerHTML, /data-sub="2">[\s\S]*?<span class="tksub-s">Built<\/span>/);
  // kosmos#8140: and it reads On hold, not Open.
  assert.match(els['tk-subs'].innerHTML, /data-sub="2">[\s\S]*?<span class="tksub-s">On hold<\/span>/);
});

/* #3898 (April's review of #3885): the new strings a person or an agent types (a task's sentence, its
   parent's sentence) reach innerHTML on four new paths. Each is fed markup-shaped text through the
   page's REAL esc(), lifted like everything else here, and must arrive as text, never as markup. The
   control runs the same path with an esc that passes text through, and must see the raw tag, so a
   path that stopped reaching innerHTML at all cannot pass by accident. */
const ESC = new Function(page.liftAll(SCRIPT, ['esc']) + '\nreturn esc;')();
const EVIL = '<img src=x onerror=alert(1)>';
const rawTag = /<img src=x onerror/;
const escapedTag = /&lt;img src=x onerror=alert\(1\)&gt;/;
const PASS = (s) => String(s);

const evilRows = () => {
  const q = projects.create({ name: 'Escapes' });
  tasks.create(q.id, { sentence: EVIL });                       // 1, the parent
  tasks.create(q.id, { sentence: 'child ' + EVIL, parent: 1 }); // 2
  return { q, rows: tasks.allTasks().filter((t) => t.projectId === q.id) };
};
const W1 = evilRows();

const tskRowWith = (escFn, t, at) => new Function('TSK', 'LAST', 'esc', 'agoWords', 'tskKey', 'claimNotReported', 'tskAgentName',
  GROUPS + '\n' + page.liftAll(SCRIPT, ['pjChainText', 'pjChainSpoken', 'tskChainOf', 'tskRow']) + '\nreturn tskRow;')(
  { sel: new Set(), by: 'status', fold: new Set() }, [], escFn, () => 'just now', tskKey, () => '', (s) => s)(t, at);

test('#3898: the Tasks view row escapes the sentence and the parent\'s sentence in its crumb', () => {
  const child = W1.rows.find((t) => t.number === 2);
  assert.equal(child.parentSentence, EVIL, 'PRE-CONTROL: the engine hands the parent\'s sentence to the row');
  const html = tskRowWith(ESC, child, { depth: 0, crumb: true, kids: 0 });
  assert.doesNotMatch(html, rawTag);
  assert.match(html, /<span class="tsk-part">Part of #1 &lt;img src=x onerror=alert\(1\)&gt;<\/span>/);
  assert.match(tskRowWith(PASS, child, { depth: 0, crumb: true, kids: 0 }), rawTag, 'CONTROL: without esc the raw tag reaches the row');
});

function paintColumn(escFn, project) {
  const els = { 'pj-tasklist': { innerHTML: '' }, 'pj-alltasks': { hidden: true, textContent: '' } };
  const src = [page.liftAll(SCRIPT, ['tkFace', 'tkSayPart', 'claimNotReported', 'taskClaimHtml', 'tkMemberName', 'taskNest', 'paintProjectTasks']),
    'let TK_LIST_HTML = null;'].join('\n');
  new Function('document', 'esc', 'discTint', 'discInk', 'initials', 'project', src + '\n; paintProjectTasks(project);')(
    { getElementById: (id) => els[id] || null }, escFn, () => '#dfe5ea', () => '#4a5560', (n) => String(n).slice(0, 2), project);
  return els['pj-tasklist'].innerHTML;
}
const joinedEvil = () => {
  const rec = projects.readAll().find((x) => x.id === W1.q.id);
  return { ...rec, tasks: projects.joinTaskClaims(rec.tasks, projects.readAll(), [], [], { name: rec.name, id: rec.id }) };
};

test('#3898: the project column escapes a card\'s sentence and its "Part of" crumb', () => {
  const ep = joinedEvil();
  // Only the child in the column, so its parent is "not in the list" and the crumb must show.
  const onlyChild = { ...ep, tasks: ep.tasks.filter((t) => t.number === 2) };
  const html = paintColumn(ESC, onlyChild);
  assert.match(html, /tkcard-part-of/, 'PRE-CONTROL: the crumb is drawn at all');
  assert.doesNotMatch(html, rawTag);
  assert.match(html, /<span class="tkcard-part-of">Part of #1 &lt;img src=x onerror=alert\(1\)&gt;<\/span>/, 'the crumb carries the parent\'s sentence, escaped');
  assert.match(paintColumn(PASS, onlyChild), rawTag, 'CONTROL: without esc the raw tag reaches the column');
});

function paintSubs(escFn, project, parentNumber) {
  const els = { 'tk-subs': { innerHTML: '' }, 'tk-subs-done': { hidden: true }, 'tk-partof-row': { hidden: true }, 'tk-partof': { textContent: '', dataset: {} } };
  const t = project.tasks.find((x) => x.number === parentNumber);
  new Function('document', 'esc', 'p', 't', page.liftAll(SCRIPT, ['tkPaintSubtasks']) + '\n; tkPaintSubtasks(p, t, false);')(
    { getElementById: (id) => els[id] || null }, escFn, project, t);
  return els;
}

test('#3898: the task page escapes each subtask\'s sentence, and names its parent as text', () => {
  const ep = joinedEvil();
  const parentPage = paintSubs(ESC, ep, 1);
  assert.match(parentPage['tk-subs'].innerHTML, /data-sub="2"/, 'PRE-CONTROL: the subtask is listed');
  assert.doesNotMatch(parentPage['tk-subs'].innerHTML, rawTag);
  assert.match(parentPage['tk-subs'].innerHTML, /child &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(paintSubs(PASS, ep, 1)['tk-subs'].innerHTML, rawTag, 'CONTROL: without esc the raw tag reaches the list');
  // The Part of line is textContent, so the parent's sentence is text by construction.
  const childPage = paintSubs(ESC, ep, 2);
  assert.equal(childPage['tk-partof'].textContent, '#1 ' + EVIL);
  assert.equal(childPage['tk-partof-row'].hidden, false);
});

function fillParents(escFn, project) {
  const sel = { value: '', innerHTML: '', selectedIndex: 0, dataset: {} };
  new Function('document', 'esc', 'NT_PARENT', 'p', page.liftAll(SCRIPT, ['ntFillParents']) + '\n; ntFillParents(p, false);')(
    { getElementById: (id) => (id === 'nt-parent' ? sel : null) }, escFn, null, project);
  return sel.innerHTML;
}

test('#3898: New task\'s "Part of" picker escapes each open task\'s sentence', () => {
  const ep = joinedEvil();
  const html = fillParents(ESC, ep);
  assert.match(html, /<option value="1">/, 'PRE-CONTROL: the open task is offered');
  assert.doesNotMatch(html, rawTag);
  assert.match(html, escapedTag);
  assert.match(fillParents(PASS, ep), rawTag, 'CONTROL: without esc the raw tag reaches the picker');
});

test('kosmos#5956 review 3: the project card chip says "all subtasks built" only when every subtask is closed or built, and never on a closed parent', () => {
  const rec0 = projects.create({ name: 'Card built ' + Math.random().toString(36).slice(2), agents: ['rex'] });
  const top = tasks.create(rec0.id, { sentence: 'Launch' });
  const a = tasks.create(rec0.id, { sentence: 'Copy', parent: top.number, who: 'rex' });
  const b = tasks.create(rec0.id, { sentence: 'Photos', parent: top.number, who: 'rex' });
  const chipOf = () => {
    const rec = projects.readAll().find((x) => x.id === rec0.id);
    const joined = { ...rec, tasks: projects.joinTaskClaims(rec.tasks, projects.readAll(), [], [], { name: rec.name, id: rec.id }) };
    const only = { ...joined, tasks: joined.tasks.filter((t) => t.number === top.number) };
    const m = paintColumn(ESC, only).match(/<span class="tsk-chip"[^>]*>[\s\S]*?<\/span>/);
    return m ? m[0] : '';
  };
  assert.equal(tasks.setBuilt(rec0.id, a.number, { by: 'rex', note: 'copy is in' }).ok, true);
  assert.doesNotMatch(chipOf(), /all subtasks built/, 'CONTROL: Photos is neither closed nor built');
  tasks.close(rec0.id, b.number);
  assert.match(chipOf(), /1\/2, all subtasks built/);
  tasks.close(rec0.id, a.number);
  assert.match(chipOf(), /2\/2, all subtasks done/, 'all closed: done wins');
  tasks.close(rec0.id, top.number);
  assert.doesNotMatch(chipOf(), /all subtasks built/, 'a closed parent says nothing about built');
});

test('#6923: a subtask closed as replaced reads Replaced in its parent\'s list; a plain closed one reads Done', () => {
  const els = { 'tk-subs': { innerHTML: '' }, 'tk-subs-done': { hidden: true }, 'tk-subs-built': { hidden: true }, 'tk-partof-row': { hidden: true }, 'tk-partof': { textContent: '', dataset: {} } };
  const project = { tasks: [
    { number: 1, sentence: 'Launch', parent: null, progress: { closed: false } },
    { number: 2, sentence: 'Copy', parent: 1, progress: { closed: true }, replacedBy: 3 },
    { number: 3, sentence: 'Copy again', parent: 1, progress: { closed: true } },
  ] };
  new Function('document', 'esc', 'p', 't', page.liftAll(SCRIPT, ['tkPaintSubtasks']) + '\n; tkPaintSubtasks(p, t, false);')(
    { getElementById: (id) => els[id] || null }, ESC, project, project.tasks[0]);
  assert.match(els['tk-subs'].innerHTML, /data-sub="2">[\s\S]*?<span class="tksub-s">Replaced<\/span>/);
  assert.match(els['tk-subs'].innerHTML, /data-sub="3">[\s\S]*?<span class="tksub-s">Done<\/span>/, 'CONTROL: a plain close still reads Done');
});

test('#6923: a Tasks view row closed as replaced says so under the row; a plain closed row does not', () => {
  const base = { number: 4, sentence: 'First try', projectId: 'p', projectName: 'P', projectPath: ['P'], state: 'closed', whoNames: [], parent: null, subtasks: { total: 0 } };
  const html = tskRowWith(ESC, { ...base, replacedBy: 5 }, { depth: 0, crumb: false, kids: 0 });
  assert.match(html, /<div class="why tsk-replaced">Replaced by task 5<\/div>/);
  assert.doesNotMatch(tskRowWith(ESC, base, { depth: 0, crumb: false, kids: 0 }), /tsk-replaced/, 'CONTROL: a plain close has no replaced line');
  assert.doesNotMatch(tskRowWith(ESC, { ...base, state: 'open', replacedBy: 5 }, { depth: 0, crumb: false, kids: 0 }), /tsk-replaced/, 'an open row never says replaced');
});

/* kosmos#8352: a long built note says there is more on the row; a short one is untouched. */
test('kosmos#8352: the row shows the start of a long built note and says the rest is on its page', () => {
  const base = Object.assign({}, rows().find((t) => t.number === 1), { state: 'built', builtAt: new Date().toISOString() });
  const at = { depth: 0, crumb: false, kids: 0 };
  const long = 'a'.repeat(281) + 'THE-TAIL';
  const cut = rowHtml(Object.assign({}, base, { builtNote: long }), at);
  assert.match(cut, /a{240}\.\.\. \(the rest is on its page\)/);
  assert.equal(cut.includes('THE-TAIL'), false);
  const whole = rowHtml(Object.assign({}, base, { builtNote: 'b'.repeat(280) }), at);
  assert.match(whole, /b{280}/);
  assert.equal(whole.includes('the rest is on its page'), false, 'CONTROL: a note that fits is shown whole');
  const emoji = rowHtml(Object.assign({}, base, { builtNote: '\u{1F600}'.repeat(300) }), at);
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji), false, 'never half an emoji');
  assert.match(emoji, /\(the rest is on its page\)/);
});

/* kosmos#8301: built, and closed without running, are said apart from done. */
test('kosmos#8301: the chip and label say built and closed without running apart from done', () => {
  const row = Object.assign({}, rows().find((t) => t.number === 1), { subtasks: { done: 2, built: 1, held: 0, unrun: 1, total: 4 } });
  const html = rowHtml(row, { depth: 0, crumb: false, kids: 0 });
  assert.match(html, /title="1 of 4 subtasks done, 1 built, 1 dropped"/);
  assert.match(html, /<span>1\/4<span class="vh"> subtasks done<\/span>, 1 built, 1 dropped<\/span>/);
});

test('kosmos#8301: every subtask closed, one without running: not "all subtasks done", and Close it stays', () => {
  const row = Object.assign({}, rows().find((t) => t.number === 1), { state: 'open', closedAt: null, subtasks: { done: 2, built: 0, held: 0, unrun: 1, total: 2 } });
  const html = rowHtml(row, { depth: 0, crumb: false, kids: 0 });
  assert.match(html, /all subtasks closed<\/span><button type="button" data-close-parent=/);
  assert.doesNotMatch(html, /all subtasks done/);
});

/* kosmos#8552: a done row says how it closed, from the REAL engine's closedHow on the allTasks row. */
test('kosmos#8552: a closed Tasks view row says how it closed, in the engine word', () => {
  const q = projects.create({ name: 'Closed how rows' });
  const a = tasks.create(q.id, { sentence: 'with a file' });
  tasks.setBuilt(q.id, a.number, { person: true, fingerprint: 'sha256:' + 'c'.repeat(64) });
  tasks.close(q.id, a.number);
  const b = tasks.create(q.id, { sentence: 'on words' });
  tasks.setBuilt(q.id, b.number, { person: true, note: 'it is fine' });
  tasks.close(q.id, b.number);
  const c = tasks.create(q.id, { sentence: 'never built' });
  tasks.close(q.id, c.number);
  const d = tasks.create(q.id, { sentence: 'still open' });
  const lift = (t) => new Function('TSK', 'LAST', 'esc', 'agoWords', 'tskKey', 'claimNotReported', 'tskAgentName',
    GROUPS + '\n' + page.liftAll(SCRIPT, ['pjChainText', 'pjChainSpoken', 'tskChainOf', 'tkClosedHowWords', 'tskRow']) + '\nreturn tskRow;')(
    { sel: new Set(), by: 'status', fold: new Set() }, [], ESC, () => 'just now', tskKey, () => '', (s) => s)(t, { depth: 0, crumb: false, kids: 0 });
  const rowOf = (n) => { const r = tasks.allTasks().find((t) => t.projectId === q.id && t.number === n); return { ...r, state: tasks.taskState(r) }; };
  assert.match(lift(rowOf(a.number)), /<div class="why tsk-closedhow">Closed with a change<\/div>/);
  assert.match(lift(rowOf(b.number)), /<div class="why tsk-closedhow">Closed on a note<\/div>/);
  assert.match(lift(rowOf(c.number)), /<div class="why tsk-closedhow">Closed without being marked built<\/div>/);
  assert.equal(rowOf(d.number).state === 'closed', false, 'PRE-CONTROL: d is open');
  assert.doesNotMatch(lift(rowOf(d.number)), /tsk-closedhow/, 'CONTROL: an open row says nothing');
  assert.doesNotMatch(lift({ ...rowOf(a.number), landedCheck: 'missing' }), /tsk-closedhow/, 'a change the board cannot find is not said to exist');
});

/* kosmos#10696 part 3 review 3: a built repeating subtask reads Built, but the page never offers to close it with the
   rest (closing it would end its runs; the engine's close --with-built leaves it too). */
test('#10696 part 3: a built repeating subtask is Built but not offered for close-all, in the paint and the press; control: a built one-off', () => {
  const els = { 'tk-subs': { innerHTML: '' }, 'tk-subs-done': { hidden: true }, 'tk-subs-built': { hidden: true }, 'tk-partof-row': { hidden: true }, 'tk-partof': { textContent: '', dataset: {} } };
  const project = { tasks: [
    { number: 1, sentence: 'Launch', parent: null, progress: { closed: false } },
    { number: 2, sentence: 'Sync', parent: 1, progress: { closed: false }, builtAt: '2026-10-12T15:00:00Z', repeat: { every: 'hour' } },
  ] };
  const paint = () => new Function('document', 'esc', 'p', 't', page.liftAll(SCRIPT, ['tkPaintSubtasks']) + '\n; tkPaintSubtasks(p, t, false);')(
    { getElementById: (id) => els[id] || null }, ESC, project, project.tasks[0]);
  paint();
  assert.match(els['tk-subs'].innerHTML, /data-sub="2">[\s\S]*?<span class="tksub-s">Built<\/span>/, 'it still reads Built');
  assert.equal(els['tk-subs-built'].hidden, true, 'no close-all offer');
  delete project.tasks[1].repeat;
  paint();
  assert.equal(els['tk-subs-built'].hidden, false, 'control: a built one-off is offered');
  const rollup = PAGE_HTML_5956.slice(PAGE_HTML_5956.indexOf("getElementById('tk-subs-closeall').addEventListener"));
  const handler = rollup.slice(0, rollup.indexOf('\n});\n'));
  assert.match(handler, /const built = \(x\) => [^\n]*&& !x\.repeat;/, 'the press filters the same way');
});
