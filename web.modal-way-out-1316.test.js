'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#1316: every modal has a way back that is not the action.
 *
 * Josh, on Cmd-Q: "we also need a Cancel here... Right now I hit it and if I'm
 * like 'Oh crap, I didn't mean to quit the app,' I'm stuck."
 *
 * 🛑 THIS IS THE SWEEP, NOT THE TWO FIXES. Two repairs would close the card and
 * leave the class open, and the card says why: a missing default, not two
 * misses. So this asserts the property across EVERY modal in the page, and the
 * count is part of the assertion: a check that walks two modals and passes says
 * nothing about the ten nobody looked at.
 *
 *   node --test web.modal-way-out-1316.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PAGE = fs.readFileSync(process.env.PLUS_PAGE || 'web/index.html', 'utf8');
const SWIFT = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');

/** Every element in the page carrying aria-modal, by the id of its backdrop. */
function modals() {
  const out = [];
  const re = /<(\w+)([^>]*aria-modal[^>]*)>/g;
  let m;
  while ((m = re.exec(PAGE))) {
    const before = PAGE.slice(0, m.index);
    const ids = [...before.matchAll(/<\w+[^>]*id="([^"]+)"[^>]*>/g)].map((x) => x[1]);
    out.push(ids[ids.length - 1]);
  }
  return out;
}

test('the sweep still covers every modal, and the count is the assertion', () => {
  /* 🔑 A FLOOR AND A CEILING. Without the floor a renamed attribute finds zero
     modals and this file passes while checking nothing. Without the ceiling a
     new modal joins the page and nobody notices it was never swept. */
  const found = modals();
  assert.ok(found.length >= 12,
    `only ${found.length} modals found; the sweep stopped seeing them, so every assertion below is vacuous`);
  assert.ok(found.length <= 30,   // 30: kosmos#10783's Start a restored agent; 29: kosmos#8719's Link this window to Kosmos confirm; 28: kosmos#8631's Block them? confirm; 27: kosmos#6255's Help Kosmos grow; 26: kosmos#7614's Delete message confirm; 25: kosmos#7365's Archive older messages confirm; 24: #6722's picture editor; 23: #5393's At a glance sheet; 18: #3955's Kosmos has been updated window; 19: #4080's Lost your phone? dialog; 20: #4343's restart screen (#4820 removed #4288's Community notice); 21: #4930's file preview; 22: #4649's invite sheet
    `${found.length} modals now, up from 30 (kosmos#10783's Start a restored agent). A new one joined the page: sweep it, then raise this number.`);
});

/**
 * ⭐ THE SWEEP ITSELF, AS A TABLE. Every modal, named, with the mechanism that
 * lets Escape out of it. This replaced a proximity heuristic (does "Escape"
 * appear within N characters of the id) which gave a FALSE NEGATIVE on code I
 * had just written and knew worked: `changeDialog` holds its element in a local
 * called `back`, so the id is nowhere near the handler.
 *
 * 🛑 A PROXIMITY GUESS IS NOT AN ASSERTION. It fails when code moves and passes
 * when two unrelated things sit close together, and both directions are silent.
 * A table costs more lines and says what was actually checked.
 */
const ESCAPES_VIA = {
  /* #3955: the "Kosmos has been updated" window. Its Escape is a document keydown listener that finds
     the window by id and closes it first (its backdrop id sits in WN_HTML so this sweep can name it). */
  invitestep:       /getElementById\('invitestep'\);\n\s*if \(!back \|\| wnCovered\(\)\) return;\n\s*if \(e\.key === 'Escape'\)/,
  whatsnew:         /getElementById\('whatsnew'\);\n\s*if \(!back \|\| wnCovered\(\)\) return;\n\s*if \(e\.key === 'Escape'\)/,
  /* #6722: the picture editor. One keydown listener: while it is open, Escape cancels it (Cancel, nothing changes),
     and (review 4) no key goes past it to a window under it. */
  cropmodal:        /cropmodal'\)\.hidden\) return;\n\s*e\.stopImmediatePropagation\(\);[\s\S]{0,200}if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); cropFinish\(false\); return; \}/,
  updconfirm:       /Escape[\s\S]{0,300}updconfirm/,
  'hist-modal':     /Escape[\s\S]{0,300}hist-modal/,
  'ra-modal':       /Escape[\s\S]{0,400}ra-modal/,   // kosmos#10783: Escape leaves the agent stopped
  'msgdel-modal':   /Escape[\s\S]{0,300}msgdel-modal/,   // kosmos#7614: Escape keeps the message (Keep it)
  'xblock-modal':   /Escape[\s\S]{0,400}xblock-modal/,   // kosmos#8631: Escape does not block (Don't block)
  /* kosmos#8719 part 2: Escape closes the link confirm without linking (its harmless answer, Not now). */
  'link-modal':     /e\.key !== 'Escape' \|\| document\.getElementById\('link-modal'\)\.hidden\) return;/,
  'pol-modal':      /pol-modal'\)\.hidden\) return;/,
  'doc-modal':      /Escape[\s\S]{0,300}doc-modal/,
  'rst-modal':      /Escape[\s\S]{0,300}rst-modal/,
  'chg-modal':      /const onEsc = \(e\) => \{\n\s*if \(e\.key !== 'Escape'/,
  /* kosmos#7365 slice 3b: Escape closes the archive confirm while the choice is still the person's (not while Archive runs). */
  'pjarch-modal':   /getElementById\('pjarch-modal'\)[\s\S]{0,2000}const onEsc = \(e\) => \{\n\s*if \(back\.hidden \|\| ask !== PJ_ARCH_ASK_GEN\) return;[\s\S]{0,400}?\n\s*if \(e\.key === 'Escape' && !go\.disabled\) \{ close\(\); return; \}/,
  'nt-modal':       /Escape[\s\S]{0,300}nt-modal/,
  'mem-modal':      /mem-modal'\)\.hidden\) return;/,
  'acct-add-modal': /Escape[\s\S]{0,300}acct-add-modal/,
  'del-modal':      /del-modal'\)\.addEventListener\('keydown'[\s\S]{0,80}Escape/,
  'rm-modal':       /Escape[\s\S]{0,300}rm-modal/,
  /* #1704 slice-3: the create-a-Kosmos modal. Its Escape lives in the multiple-
     Kosmos switcher's keydown listener, which closes this modal (before the menu)
     on Escape. The table caught it the moment the modal was added, as designed. */
  'world-add-modal': /Escape[\s\S]{0,300}world-add-modal/,
  'wv-modal': /'Escape'\) return;[\s\S]{0,500}'wv-modal'\)\.hidden\) \{ wvClose\(\); return; \}/,
  /* #1704 item 14.1: the rename-a-Kosmos modal. Its Escape is the first branch of
     the switcher's keydown listener (closes the rename modal before the create modal
     and the menu). Caught by the table the moment the modal was added, as designed. */
  'world-rename-modal': /Escape[\s\S]{0,300}world-rename-modal/,
  /* #6: the switch-confirm modal. Its Escape is the FIRST branch of the switcher's
     global keydown listener (closes the switch modal before the rename/add modals and
     the menu), matching the sibling world modals rather than an element-scoped listener. */
  'world-switch-modal': /world-switch-modal'\)\.hidden\) \{ worldswSwitchCancel/,
  /* Added by kosmos#1303 H: the add-a-member picker became a dialog, and this
     sweep caught it the moment it did -- the table refused a modal nobody had
     checked. The guard doing its job on its own author. */
  'am-modal':      /am-modal'\)\.hidden\) return;/,
  /* #3495: the Kosmos+ gate modal (Join tab / grayed Add-external prompts). Its Escape is a global
     keydown listener that closes it via hidePlusGate when it is not hidden; it also traps Tab among
     its two buttons and restores focus to the opener on close. The regex pins that exact mechanism,
     not mere Escape/id co-occurrence. */
  'plus-gate-modal': /plus-gate-modal'\)\.hidden\) hidePlusGate/,
  /* #4080: "Lost your phone?" (the second-step reset), the same machinery: a document-level Escape guarded on
     hidden, and a Tab trap between Close and Reset; Close returns focus to the link. */
  'plus-lost-modal': /plus-lost-modal'\)\.hidden\) plusLostClose/,
  /* kosmos#4649: the invite sheet ("Invite someone outside your Kosmos"). A document-level Escape guarded on
     hidden, closing through fedInviteClose, which returns focus to the "+" that opened it. */
  'fedinv-modal':    /fedinv-modal'\)\.hidden\) return;\n\s*e\.stopPropagation\(\);[^\n]*\n\s*fedInviteClose\(\);/,
  /* #4930: the full-page file preview. Its Escape is a capture-phase document keydown that finds it by id and closes it
     (its backdrop id sits in PV_HTML so this sweep can name it). */
  'pv-preview':      /getElementById\('pv-preview'\);\n\s*if \(!back \|\| pvCovered\(\)\) return;\n\s*if \(e\.key === 'Escape'\)/,
};

test('every modal has a named way out with Escape, and the table covers them all', () => {
  const found = modals().filter((id) => id !== 'fr-dots' && id !== 'firstrun' && id !== 'restart-screen');
  const untabled = found.filter((id) => !(id in ESCAPES_VIA));
  assert.deepEqual(untabled, [],
    'these modals are not in the table, so nobody checked them: ' + untabled.join(', '));

  const missing = [];
  for (const [id, re] of Object.entries(ESCAPES_VIA)) {
    if (!re.test(PAGE)) missing.push(id);
  }
  assert.deepEqual(missing, [], 'these modals lost their Escape: ' + missing.join(', '));

  /* 🔑 THE CONTROL. Every pattern above is specific enough to fail, so prove the
     harness can say no: a modal that does not exist must not match anything. */
  assert.equal(/Escape[\s\S]{0,300}no-such-modal-xyz/.test(PAGE), false,
    'the matcher says yes to a modal that does not exist');
});

test('first-run is excluded deliberately, and that exclusion is stated', () => {
  /* It is a flow with its own Not-now controls, not a dismissible dialog, and
     Escape through it would drop somebody into a half-configured product. Named
     here so the exclusion is a decision on the record rather than a gap. */
  const found = modals();
  assert.ok(found.includes('fr-dots') || found.includes('firstrun'),
    'first-run stopped being a modal, so this exclusion may no longer be needed');
});

test('the restart screen is excluded deliberately, and that exclusion is stated', () => {
  /* #4343: "Kosmos requires a full restart" has no Escape and no button on purpose. The board behind
     it is not answering, so there is nothing to go back to; it leaves by itself on the first poll that
     answers, and while it is up a window capture listener keeps every key from the page behind it. */
  assert.ok(modals().includes('restart-screen'), 'the restart screen stopped being a modal, so this exclusion may no longer be needed');
  assert.match(PAGE, /window\.addEventListener\('keydown', \(e\) => \{ if \(document\.querySelector\('\.restart-back'\)\) e\.stopPropagation\(\); \}, true\);/,
    'the restart screen lost the listener that keeps keys from the page behind it');
});

test('the modal Josh got stuck in refuses Escape only while the request is in flight', () => {
  /* ⚠️ NOT "Escape always closes it". Once the destructive button is pressed the
     switch is happening, and hiding the modal then would tell the person they
     cancelled something that is going ahead. A key that silently means the
     opposite of what it says is worse than one that does nothing. */
  const at = PAGE.indexOf('const onEsc = (e) => {');
  assert.notEqual(at, -1, 'the changeDialog Escape handler is gone');
  const fn = PAGE.slice(at, PAGE.indexOf('};', at) + 2);
  assert.match(fn, /goBtn\.disabled/, 'Escape no longer refuses to fire mid-flight');
  assert.match(fn, /back\.hidden/, 'Escape can fire for a dialog nobody opened');
  // And it is torn down, or reopening stacks handlers.
  const closeAt = PAGE.indexOf('const close = () => {\n    back.hidden = true;');
  assert.notEqual(closeAt, -1, 'the changeDialog close is gone');
  // Slice the whole close() body (to its closing `};`), not a fixed 300-char window: the body
  // carries comments now (#2692 added one), and a length-bounded slice would false-red on a
  // longer comment while the teardown it checks is unchanged. Same robust pattern as onEsc above.
  const closeFn = PAGE.slice(closeAt, PAGE.indexOf('};', closeAt) + 2);
  assert.match(closeFn, /removeEventListener\('keydown', onEsc\)/,
    'the Escape listener is never removed, so reopening the dialog stacks them');
  /* 🛑 AND IT IS ACTUALLY ATTACHED. A perturbation that deleted the
     addEventListener left every other assertion here green: the handler still
     EXISTED, it just never ran. Defining a listener and registering it are two
     facts and this file was only checking the first. */
  assert.match(PAGE, /document\.addEventListener\('keydown', onEsc\);\n  keep\.onclick = close;/,
    'the changeDialog Escape handler is defined but never registered, so it does nothing');
});

/* ── the native app ─────────────────────────────────────────────────────── */

test('the quit dialog has a Cancel, and it is the button Escape lands on', () => {
  assert.match(SWIFT, /static let quitButtons[\s\S]{0,200}\["Close the app", "Cancel"\]/,
    'the quit dialog lost its Cancel');
  const keys = SWIFT.match(/static func quitKeyEquivalents[\s\S]*?\n    \}/);
  assert.ok(keys, 'quitKeyEquivalents is gone');
  assert.match(keys[0], /cancelIndex \{ return "\\u\{1b\}" \}/, 'Escape no longer lands on Cancel');
  assert.match(keys[0], /returnIndex \{ return "\\r" \}/, 'Return no longer lands anywhere');
});

test('the quit dialog BRANCHES on the answer instead of confirming whatever comes back', () => {
  /* 🛑 THE ACTUAL DEFECT. It had one button and treated ANY return from
     runModal() as "Close the app" -- so Escape quit the app. Not "Escape did
     nothing": an NSAlert with one button returns on Escape too, and every
     return was read as confirmation. The only way out of a dialog about
     quitting was to quit. */
  const at = SWIFT.indexOf('private func showQuitDialog()');
  assert.notEqual(at, -1, 'showQuitDialog is gone');
  const fn = SWIFT.slice(at, SWIFT.indexOf('\n    }', at) + 6);
  assert.match(fn, /guard clicked == spec\.destructiveIndex else \{/,
    'the quit dialog stopped branching on which button was pressed');
  assert.match(fn, /return false/, 'there is no path out of showQuitDialog that keeps the app open');
  assert.doesNotMatch(fn, /any return from runModal/,
    'the one-button comment is still there, so the second button was not really added');
});

test('the accept branch is derived from the spec, not a hardcoded first-button literal', () => {
  // The house rule, stated on the relaunch alert: with the literal, swapping the
  // two TITLES inverts the product silently and Cancel becomes the quit.
  const at = SWIFT.indexOf('private func showQuitDialog()');
  const fn = SWIFT.slice(at, SWIFT.indexOf('\n    }', at) + 6);
  assert.doesNotMatch(fn, /clicked == 0\b/, 'the branch compares against a literal index');
  assert.match(fn, /spec\.destructiveIndex/, 'the branch no longer reads the spec');
});
