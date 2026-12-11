"use strict";
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #1786: a hand-edited (dirty) create-agent form must not persist across role re-picks.
 *
 * refillDetails(resetDirty) is the single choke-point: step two (cstep('name')) is reached
 * ONLY through the role-next handler, which calls refillDetails(roleChanged). Before this fix,
 * a role CHANGE reset only the two dirty-guarded fields (label, instructions); name, avatar and
 * projects were reset in openCreate and nowhere else, so a role re-pick left them carrying the
 * previous role's entries -- a half-reset form, and the false-completeness the card warns about.
 *
 * These run the SHIPPED function against a fake document, so what is under test is the code that
 * ships, not a paraphrase. resetDirty=true is a role change (reset the whole form to the new
 * template); resetDirty=false is re-entering step two with the SAME role (keep the person's words).
 *
 *   node --test web.create-role-reset-1786.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const PAGE = fs.readFileSync('web/index.html', 'utf8');
const SCRIPT = PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];

const at = SCRIPT.indexOf('function refillDetails(resetDirty)');
assert.ok(at > 0, 'refillDetails moved; re-anchor this test');
const fn = SCRIPT.slice(at, SCRIPT.indexOf('\n}\n', at) + 2);

// Run the real refillDetails against a fake document + stubbed globals, and report the
// observable state after the call.
function run(resetDirty, seed) {
  const els = {
    'create-name': { value: seed.name },
    'create-msg': { textContent: seed.msg },
    'create-label': { value: seed.label },
    'create-instr': { value: seed.instr },
    'create-avatar': { value: seed.avatarInput },
    'genav-hint': { textContent: seed.hint },
    'create-instr-note': { textContent: 'stale' },
    'create-job': { value: seed.job },   // kosmos#10833: Describe it yourself's short job box
    'create-job-note': { textContent: 'stale' },
  };
  const document = { getElementById: (id) => els[id] };
  const wrap = `
    let INSTR_DIRTY = _s.dirty, LABEL_DIRTY = _s.dirty, AVATAR_FILE = _s.avatar,
        CREATE_PROJECTS = _s.projects, LAST_TYPED_NAME = 'x',
        LAST_MARK_SEED = _s.markSeed, PENDING_AVATAR = _s.pendingAvatar, OWN_FULL = _s.ownFull;
    // kosmos#10833: which of the two boxes shows; its own pin is in engine/create.test.js, so a no-op here.
    const paintOwnJob = () => {};
    const PICKED = 'pm';
    const roleByKey = () => ({ key: 'pm', label: 'Project Manager', instructions: 'pm {{NAME}}' });
    // Faithful to the real instrTemplate: it embeds create-name's value (the {{NAME}} slot),
    // so this exercises the load-bearing ordering (name cleared BEFORE the template refills).
    const instrTemplate = () => 'do the work, ' + (document.getElementById('create-name').value.trim() || 'your agent');
    // #1834 added a resetCreateProvider() call to refillDetails' resetDirty branch. This test
    // asserts the step-two FIELD resets, which are orthogonal to the provider reset, so it stubs
    // it as a no-op. resetCreateProvider's own behaviour + wiring are covered by
    // web.create-provider-reset-1834.test.js.
    const resetCreateProvider = () => {};
    // kosmos#8051 added createKeptLine(false) to the same branch (the kept form's line); its own behaviour is covered by
    // docs/browser-checks/render-nomodel-8040.js, so here it is a no-op too.
    const createKeptLine = () => {};
    ${fn}
    refillDetails(_resetDirty);
    return {
      name: document.getElementById('create-name').value,
      msg: document.getElementById('create-msg').textContent,
      label: document.getElementById('create-label').value,
      instr: document.getElementById('create-instr').value,
      avatar: AVATAR_FILE,
      avatarInput: document.getElementById('create-avatar').value,
      hint: document.getElementById('genav-hint').textContent,
      projects: CREATE_PROJECTS,
      markSeed: LAST_MARK_SEED,
      pendingAvatar: PENDING_AVATAR,
      job: document.getElementById('create-job').value,
      ownFull: OWN_FULL,
    };
  `;
  // eslint-disable-next-line no-new-func
  return new Function('document', '_s', '_resetDirty', wrap)(document, seed, resetDirty);
}

const DIRTY_SEED = {
  name: 'Alfred', msg: 'Say what this agent does.', label: 'My Own Label', instr: 'my own words',
  avatar: { name: 'pic.png' }, avatarInput: 'pic.png', hint: 'pic.png will be its picture', projects: ['proj-a'],
  markSeed: 'old-seed', pendingAvatar: { name: 'pic.png' }, dirty: true, job: 'my job', ownFull: true,
};

test('#1786: a role CHANGE (resetDirty=true) resets the WHOLE form, not just label+instructions', () => {
  const r = run(true, DIRTY_SEED);
  // The two fields that were already reset before this card:
  assert.equal(r.label, 'Project Manager', 'label did not reset to the new role template');
  assert.match(r.instr, /your agent/, 'instructions did not reset to the new role template');
  assert.doesNotMatch(r.instr, /Alfred/, 'the template embedded the STALE name: name must be cleared BEFORE instrTemplate() runs');
  // The fields this card adds -- the residue that used to persist, matching openCreate's set:
  assert.equal(r.name, '', 'the name persisted across a role change (the measured residue)');
  assert.equal(r.msg, '', 'a stale validation status (create-msg) persisted across a role change');
  assert.equal(r.avatar, null, 'the avatar file persisted across a role change');
  assert.equal(r.avatarInput, '', 'the avatar input was not cleared across a role change');
  assert.equal(r.hint, '', 'the avatar hint persisted across a role change');
  assert.deepEqual(r.projects, [], 'the picked projects persisted across a role change');
  assert.equal(r.markSeed, null, 'the mark seed persisted across a role change (openCreate clears it)');
  assert.equal(r.pendingAvatar, null, 'the pending avatar persisted across a role change (openCreate clears it)');
  assert.equal(r.job, '', 'kosmos#10833: the job box persisted across a role change');
  assert.equal(r.ownFull, false, 'kosmos#10833: the full-instructions choice persisted across a role change');
});

test('#1786: re-entering step two with the SAME role (resetDirty=false) keeps the person\'s words', () => {
  const r = run(false, DIRTY_SEED);
  // The dirty guard still protects hand-entered label/instructions on a same-role return.
  assert.equal(r.label, 'My Own Label', 'a same-role return wrongly cleared the edited label');
  assert.equal(r.instr, 'my own words', 'a same-role return wrongly cleared the edited instructions');
  // And the whole-form reset must NOT fire on a same-role return.
  assert.equal(r.name, 'Alfred', 'a same-role return wrongly cleared the name');
  assert.equal(r.msg, 'Say what this agent does.', 'a same-role return wrongly cleared the status');
  assert.notEqual(r.avatar, null, 'a same-role return wrongly cleared the avatar');
  assert.deepEqual(r.projects, ['proj-a'], 'a same-role return wrongly cleared the projects');
  assert.equal(r.job, 'my job', 'kosmos#10833: a same-role return wrongly cleared the job box');
  assert.equal(r.ownFull, true, 'kosmos#10833: a same-role return wrongly closed the full instructions');
});
