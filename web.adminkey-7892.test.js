'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#7892 slice 1: the admin key block's bookkeeping in the page (plusAdminKeyShow, plusAdminKeyMaybe,
 * plusAdminKeyMake), lifted from web/index.html and run against a stand-in document and a fetch this file answers by
 * hand, so the order of answers is chosen here.
 *   node --test web.adminkey-7892.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(fs.readFileSync('web/index.html', 'utf8'));

const KEY = { org: 'org_1', adminId: 'ada@example.com', code: '3f9a21c0 7d4e88b1 c25a0f6e 91b3d7a4', createdAt: 1,
  entry: { adminId: 'ada@example.com', personId: 'ada@example.com', keyType: 'se-p256', key: 'BA', credentialId: '', fingerprint: '' } };
const SIGN_IN = 'Finish signing in to Kosmos+ on this computer first, then make your admin key.';

function world() {
  const els = {};
  const el = (id) => (els[id] ||= { id, textContent: '', value: '', hidden: false, disabled: false });
  const asked = [];   // each fetch waits here until the test answers it
  const ctx = {
    document: { getElementById: el },
    fetch: (url, init) => new Promise((resolve) => asked.push({ url, method: (init && init.method) || 'GET',
      answer: (body, status = 200) => resolve({ ok: status < 400, status, json: async () => body }) })),
    Date, JSON, String, console,
  };
  const src = [page.liftConst(SCRIPT, 'PLUS_ADMINKEY'), ...['plusAdminKeyShow', 'plusAdminKeyMaybe', 'plusAdminKeyMake', 'plusAdminKeyAside'].map((n) => page.lift(SCRIPT, n)),
    'this.S = PLUS_ADMINKEY; this.show = plusAdminKeyShow; this.maybe = plusAdminKeyMaybe; this.make = plusAdminKeyMake; this.aside = plusAdminKeyAside;'].join('\n');
  vm.runInNewContext(src, ctx);
  const settle = () => new Promise((r) => setImmediate(r));
  const read = async (body) => {   // a fresh read (the minute's throttle lifted), answered with body
    ctx.S.at = 0;
    ctx.maybe(true);
    const q = asked.pop();
    assert.equal(q.method, 'GET');
    q.answer(body);
    await settle(); await settle();
  };
  return { ctx, el, asked, settle, read };
}

test('#7892: a read\'s line goes when a later read no longer says it (CONTROL: while it does, it stays)', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: SIGN_IN });
  assert.equal(w.el('plus-org-adminkey-msg').textContent, SIGN_IN);
  assert.equal(w.el('plus-org-adminkey').hidden, false);
  await w.read({ offer: false, key: null, error: SIGN_IN });
  assert.equal(w.el('plus-org-adminkey-msg').textContent, SIGN_IN);
  await w.read({ offer: true, key: null });
  assert.equal(w.el('plus-org-adminkey-msg').textContent, '');
  assert.equal(w.el('plus-org-adminkey-row').hidden, false);
});

test('#7892: a press\'s line stays through a later read, and the made block shows the code and the entry', async () => {
  const w = world();
  await w.read({ offer: true, key: null });
  const pressed = w.ctx.make();
  const post = w.asked.pop();
  assert.equal(post.method, 'POST');
  post.answer({ ok: true, key: KEY });
  await pressed;
  const line = w.el('plus-org-adminkey-msg').textContent;
  assert.match(line, /admin key is made/);
  assert.equal(w.el('plus-org-adminkey-made').hidden, false);
  assert.equal(w.el('plus-org-adminkey-code').textContent, KEY.code);
  assert.deepEqual(JSON.parse(w.el('plus-org-adminkey-entry').value), KEY.entry);
  await w.read({ offer: false, key: KEY });
  assert.equal(w.el('plus-org-adminkey-msg').textContent, line);
});

test('#7892: a read that started before a press cannot bring back Make admin key over the key it made', async () => {
  const w = world();
  await w.read({ offer: true, key: null });
  w.ctx.S.at = 0;
  w.ctx.maybe(true);
  const stale = w.asked.pop();   // a read in flight
  const pressed = w.ctx.make();
  w.asked.pop().answer({ ok: true, key: KEY });
  await pressed;
  stale.answer({ offer: true, key: null });   // it answers after the press, with the state from before it
  await w.settle(); await w.settle();
  assert.equal(w.el('plus-org-adminkey-made').hidden, false, 'the stale read hid the key just made');
  assert.equal(w.el('plus-org-adminkey-row').hidden, true, 'the stale read offered a second key');
});

test('#7892: a press that ends after the view left the company writes neither its line nor its key', async () => {
  const w = world();
  await w.read({ offer: true, key: null });
  const pressed = w.ctx.make();
  const post = w.asked.pop();
  w.ctx.maybe(false);   // the view stops being a company while the press waits
  post.answer({ ok: true, key: KEY });
  await pressed;
  assert.equal(w.el('plus-org-adminkey-msg').textContent, '');
  assert.equal(w.ctx.S.state, null);
  assert.equal(w.el('plus-org-adminkey').hidden, true);
});

test('#7892: a press with no offer up (a read said why not) sends nothing and leaves the read\'s line', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: SIGN_IN });
  const refused = w.ctx.make();
  assert.equal(w.asked.length, 0, 'a press without an offer reached the server');   // checked before awaiting, so a wrong press fails rather than waits
  await refused;
  assert.equal(w.el('plus-org-adminkey-msg').textContent, SIGN_IN);
  await w.read({ offer: true, key: null });   // control: with the offer up, a press does ask
  const pressed = w.ctx.make();
  assert.equal(w.asked.length, 1);
  w.asked.pop().answer({ ok: true, key: KEY });
  await pressed;
});

test('#7892 review 8: a read that started before the view left the company is dropped when it lands in the next one', async () => {
  const w = world();
  w.ctx.maybe(true);
  const stale = w.asked.pop();   // the first company's read, in flight
  w.ctx.maybe(false);            // the view leaves
  await w.read({ offer: true, key: null });   // and enters another company, whose read answers first
  stale.answer({ offer: false, key: KEY });   // then the first company's answer lands
  await w.settle(); await w.settle();
  assert.equal(w.el('plus-org-adminkey-made').hidden, true, 'the first company\'s key was shown in the next view');
  assert.equal(w.el('plus-org-adminkey-row').hidden, false);
});

/* kosmos#7892 slice 2: Set this key aside, offered only where the server says (aside), then a fresh read. */
const OTHER = 'This computer already has an admin key for another company. Setting it aside takes it out of use here (it is kept, not deleted) so you can make one for your company.';
const ASIDE_OK = 'The admin key is set aside. You can make a new one.';

test('#7892 slice 2: Set this key aside shows only when the read offers it, never beside a key (CONTROL: offered, it shows)', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER });
  assert.equal(w.el('plus-org-adminkey-asiderow').hidden, true, 'shown with no aside in the read');
  await w.read({ offer: false, key: KEY, aside: true });
  assert.equal(w.el('plus-org-adminkey-asiderow').hidden, true, 'shown beside a working key');
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  assert.equal(w.el('plus-org-adminkey-asiderow').hidden, false);
});

test('#7892 slice 2: a press sends setAside, keeps its own line, and reads again so Make comes back', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  const pressed = w.ctx.aside();
  const post = w.asked.pop();
  assert.equal(post.method, 'POST');
  assert.equal(w.el('plus-org-adminkey-aside').disabled, true, 'pressable twice');
  post.answer({ ok: true, because: ASIDE_OK });
  await pressed;
  assert.equal(w.el('plus-org-adminkey-msg').textContent, ASIDE_OK);
  const again = w.asked.pop();
  assert.ok(again && again.method === 'GET', 'no fresh read after the set-aside');
  again.answer({ offer: true, key: null });
  await w.settle(); await w.settle();
  assert.equal(w.el('plus-org-adminkey-row').hidden, false, 'Make did not come back');
  assert.equal(w.el('plus-org-adminkey-asiderow').hidden, true);
  assert.equal(w.el('plus-org-adminkey-msg').textContent, ASIDE_OK, 'the press\'s line was dropped by the read');
});

test('#7892 slice 2: a press with no aside offered sends nothing', async () => {
  const w = world();
  await w.read({ offer: true, key: null });
  await w.ctx.aside();
  assert.equal(w.asked.length, 0);
});

test('#7892 slice 2 review 1: a failed set-aside keeps its own line and its button, with no read to replace it (CONTROL: a success reads again)', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  const pressed = w.ctx.aside();
  w.asked.pop().answer({ ok: false, because: 'The admin key could not be set aside. Nothing was deleted. Try again.' });
  await pressed;
  await w.settle();
  assert.equal(w.asked.length, 0, 'a read went out after the failure and would replace its line');
  assert.equal(w.el('plus-org-adminkey-msg').textContent, 'The admin key could not be set aside. Nothing was deleted. Try again.');
  assert.equal(w.el('plus-org-adminkey').hidden, false, 'the block hid with its line in it');
  assert.equal(w.el('plus-org-adminkey-asiderow').hidden, false, 'no button for another try');
  // The next read, when it comes, brings the block back in step.
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  assert.equal(w.el('plus-org-adminkey-msg').textContent, OTHER);
});

test('#7892 slice 2 review 2: a 409 (nothing left to set aside) reads again at once rather than keeping a dead button', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  const pressed = w.ctx.aside();
  w.asked.pop().answer({ ok: false, because: 'This computer has no admin key that needs setting aside.' }, 409);
  await pressed;
  const again = w.asked.pop();
  assert.ok(again && again.method === 'GET', 'no read after a 409');
  again.answer({ offer: true, key: null });
  await w.settle(); await w.settle();
  assert.equal(w.el('plus-org-adminkey-asiderow').hidden, true);
  assert.equal(w.el('plus-org-adminkey-row').hidden, false, 'Make did not come back');
  assert.equal(w.el('plus-org-adminkey-msg').textContent, '', 'the refusal stayed over a Make that works');
});

test('#7892 slice 2 review 2: the minute\'s tick during a press does not put the read\'s sentence over the press\'s line', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  const pressed = w.ctx.aside();
  const post = w.asked.pop();
  w.ctx.S.at = 0;
  w.ctx.maybe(true);   // the tick: busy, so it only paints
  assert.equal(w.asked.length, 0, 'the tick read while a press was out');
  assert.equal(w.el('plus-org-adminkey-msg').textContent, 'Setting the admin key aside.');
  post.answer({ ok: false, because: 'The admin key could not be set aside. Nothing was deleted. Try again.' }, 500);
  await pressed;
  assert.equal(w.el('plus-org-adminkey-msg').textContent, 'The admin key could not be set aside. Nothing was deleted. Try again.');
});

test('#7892 slice 2 review 3: after a set-aside, its success line stays up while the next read is out or has failed', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  const pressed = w.ctx.aside();
  w.asked.pop().answer({ ok: true, because: ASIDE_OK });
  await pressed;
  assert.equal(w.asked.length, 1, 'control: a read went out after the success');
  w.ctx.maybe(true);   // the Settings view paints again inside the minute: throttled, so this only repaints
  assert.equal(w.asked.length, 1, 'control: the repaint sent no second read');
  assert.equal(w.el('plus-org-adminkey').hidden, false, 'the block hid its success line while the read was out');
  assert.equal(w.el('plus-org-adminkey-msg').textContent, ASIDE_OK);
});

test('#7892 slice 2 review 4: a Make line does not hold the block up over a later read that offers nothing (slice 1 behaviour)', async () => {
  const w = world();
  await w.read({ offer: true, key: null });
  const pressed = w.ctx.make();
  w.asked.pop().answer({ ok: true, key: KEY });
  await pressed;
  assert.equal(w.el('plus-org-adminkey').hidden, false, 'control: the made key shows');
  await w.read({ offer: false, key: null });
  assert.equal(w.el('plus-org-adminkey').hidden, true, 'the block stayed up holding only the old line');
});

const ASIDE_NO_MAKE = 'The admin key is set aside. This Kosmos cannot make admin keys.';
test('#7892 slice 3: on a build that cannot make a key, the set-aside line stays after the read that offers nothing (CONTROL: a later read with its own line replaces it)', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  const pressed = w.ctx.aside();
  w.asked.pop().answer({ ok: true, because: ASIDE_NO_MAKE });
  await pressed;
  const again = w.asked.pop();
  assert.ok(again && again.method === 'GET', 'premise: a read went out after the success');
  again.answer({ offer: false, key: null });   // no helper: nothing to offer, no error
  await w.settle(); await w.settle();
  assert.equal(w.el('plus-org-adminkey').hidden, false, 'the block hid the set-aside line');
  assert.equal(w.el('plus-org-adminkey-msg').textContent, ASIDE_NO_MAKE);
  assert.equal(w.el('plus-org-adminkey-row').hidden, true, 'no Make offered');
  assert.equal(w.el('plus-org-adminkey-asiderow').hidden, true, 'no second set-aside offered');
  // A later read with a line of its own takes the line over, and the block follows that read from then on.
  await w.read({ offer: false, key: null, error: SIGN_IN });
  assert.equal(w.el('plus-org-adminkey-msg').textContent, SIGN_IN);
  await w.read({ offer: false, key: null });
  assert.equal(w.el('plus-org-adminkey').hidden, true, 'the old set-aside line came back to hold the block up');
});

test('#7892 slice 3: leaving the company view, or a failed set-aside, never keeps the block up by the set-aside line', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  let pressed = w.ctx.aside();
  w.asked.pop().answer({ ok: true, because: ASIDE_NO_MAKE });
  await pressed;
  w.asked.pop().answer({ offer: false, key: null });
  await w.settle(); await w.settle();
  w.ctx.maybe(false);
  assert.equal(w.el('plus-org-adminkey').hidden, true);
  assert.equal(w.ctx.S.asideSaid, false, 'left the company with the set-aside line still counted');
  // A failed press keeps its own line by the existing rule, not as a success. Review 4: started from a success, so a
  // press that forgot to clear the flag fails here too.
  const v = world();
  await v.read({ offer: false, key: null, error: OTHER, aside: true });
  pressed = v.ctx.aside();
  v.asked.pop().answer({ ok: true, because: ASIDE_NO_MAKE });
  await pressed;
  v.asked.pop().answer({ offer: false, key: null, error: OTHER, aside: true });   // stuck again (another company's key came back)
  await v.settle(); await v.settle();
  v.ctx.S.asideSaid = true;   // as if the success's hold were still counted when the next press starts
  pressed = v.ctx.aside();
  v.asked.pop().answer({ ok: false, because: 'The admin key could not be set aside. Nothing was deleted. Try again.' }, 500);
  await pressed;
  assert.equal(v.ctx.S.asideSaid, false, 'a failure was counted as a set-aside');
});

test('#7892 slice 3 review 4: a read that shows a key or offers Make retires the set-aside line\'s hold (CONTROL: before it, the line holds the block)', async () => {
  for (const later of [{ offer: false, key: KEY }, { offer: true, key: null }]) {
    const w = world();
    await w.read({ offer: false, key: null, error: OTHER, aside: true });
    const pressed = w.ctx.aside();
    w.asked.pop().answer({ ok: true, because: ASIDE_NO_MAKE });
    await pressed;
    w.asked.pop().answer({ offer: false, key: null });
    await w.settle(); await w.settle();
    assert.equal(w.el('plus-org-adminkey').hidden, false, 'control: the line holds the block');
    await w.read(later);
    assert.equal(w.ctx.S.asideSaid, false, 'the hold survived ' + JSON.stringify(later));
    await w.read({ offer: false, key: null });
    assert.equal(w.el('plus-org-adminkey').hidden, true, 'the old set-aside line held the block up again after ' + JSON.stringify(later));
  }
});

test('#7892 slice 3 review 4: a success with no line of its own does not hold the block', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: OTHER, aside: true });
  const pressed = w.ctx.aside();
  w.asked.pop().answer({ ok: true });
  await pressed;
  assert.equal(w.ctx.S.asideSaid, false);
});

test('#10826 item 3: a member\'s computer with a stuck key is not asked to make one (CONTROL: an admin\'s is)', async () => {
  const w = world();
  const stuck = 'This computer already has an admin key for another company. Setting it aside takes it out of use here (it is kept, not deleted). Only your company\'s admins make admin keys.';
  await w.read({ offer: false, key: null, error: stuck, aside: true, member: true });
  assert.equal(w.el('plus-org-adminkey').hidden, false, 'the stuck key is still said');
  assert.equal(w.el('plus-org-adminkey-what').hidden, true, 'a member was asked to make an admin key');
  assert.equal(w.el('plus-org-adminkey-row').hidden, true);
  await w.read({ offer: false, key: null, error: stuck, aside: true });
  assert.equal(w.el('plus-org-adminkey-what').hidden, false, 'premise: an admin\'s computer still says it');
});

test('#10826 item 3: while a member\'s set-aside read is out, the make line stays hidden (CONTROL: an admin\'s shows it)', async () => {
  for (const [member, hidden] of [[true, true], [false, false]]) {
    const w = world();
    await w.read({ offer: false, key: null, error: 'stuck', aside: true, ...(member ? { member: true } : {}) });
    w.ctx.S.state = null;   // as a set-aside's success leaves it while the next read is out
    w.ctx.show();
    assert.equal(w.el('plus-org-adminkey-what').hidden, hidden, member ? 'a member was asked to make a key' : 'premise');
  }
});
