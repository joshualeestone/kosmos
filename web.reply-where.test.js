'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)

/**
 * 🛑 THE LINE THIS FILE WAS WRITTEN FOR IS GONE, and its removal is the point.
 *
 * 0.2.12 shipped "Replies come back there rather than here, for now" because an
 * agent had nowhere to write. The reply path gave it somewhere, so the sentence
 * became false four hours after it shipped — and leaving it would have told
 * somebody not to look at the box the answer had just landed in.
 *
 * ⚠️ AND THE LABEL DID NOT WORK EVEN WHILE IT WAS TRUE. Josh read it, waited,
 * apologised to his agent and asked again, with the sentence directly above the
 * box he typed into. A sentence explaining why a box does not do the thing it
 * looks like it does loses to the box looking like it does that thing. The
 * remedy was never better copy.
 *
 * What survives here are the checks that outlived it: the Settings row, and the
 * box's own between-you sentence. (It once checked two standing sentences; the
 * second, the persistence line, was removed on Josh's instruction 2026-09-22.)
 *
 * The line that stopped the direct box implying a reply it could not carry.
 *
 * 🛑 WHY IT EXISTS. An agent cannot write into a direct thread: the stored
 * record has no field for a sender, so every entry is the person's message to
 * the agent (#175). Meanwhile the box heads itself "Just between you and
 * <name>", which describes a two-way place. Josh said hello to a new agent,
 * saw the answer in her terminal, saw nothing here, and waited.
 *
 * ⚠️ IT FIXES NOTHING, and the test is written to that: it pins that the screen
 * stops implying the conversation, and that it says where the answer actually
 * is. An admission that leaves somebody with nowhere to go is half a fix.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');

/* 🛑 A TEST THAT PINNED WHERE A DEAD ELEMENT SAT WAS HERE, and it is the reason
   the element outlived its sentence by a day. The paragraph stopped being
   painted on 2026-08-21 and was left in the page permanently empty; this test
   went on asserting that the empty thing came after the send button and before
   the restart note, in a file whose own header already said the line was gone.
   ⚠️ SO REMOVING THE CORPSE LOOKED LIKE A REGRESSION. That is the cost worth
   recording: a test can hold something in place long after anyone has decided
   it should be there, and geometry is the easiest thing to keep asserting about
   an element that renders nothing. Nothing here measured whether it drew. */

test('#3414: the between-you hint is gone from the direct box', () => {
  /**
   * 🛑 THIS SENTENCE WAS RULED COPY AND IS NOW REMOVED, and the reversal is
   * deliberate, not a regression. The agent-DM box was rebuilt in #3414 to match
   * the project conversation UI, locked from Josh's updated screenshot, and the
   * "Just between you and <name>. Nothing here belongs to a project." hint was
   * dropped with it (the element is gone from the markup; see the #3414 notes at
   * the d-talk-label paint and the caprow). The persistence line was already
   * removed on Josh's instruction 2026-09-22; this drops the second standing
   * sentence.
   *
   * ⚠️ TENSION WORTH FLAGGING: an earlier pass ruled this sentence keep-copy. If
   * Josh's screenshot in fact keeps it, restore the element rather than editing
   * this test. It is asserted as an ABSENCE so re-adding the hint fails here and
   * forces that decision again rather than passing silently.
   */
  assert.doesNotMatch(PAGE, /Just between you and ' \+ name \+ '\. Nothing here belongs to a project\./,
    'the between-you hint the #3414 rebuild removed is back in the page');
});

// ─────────────────────────────────────────────────────────────────────────────
// "<name> is working…" (#176)
// ─────────────────────────────────────────────────────────────────────────────

function fn(name) {
  const at = PAGE.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `${name} is not in the page`);
  let d = 0; let i = PAGE.indexOf('{', at);
  for (; i < PAGE.length; i++) {
    if (PAGE[i] === '{') d++;
    else if (PAGE[i] === '}') { d--; if (d === 0) break; }
  }
  // eslint-disable-next-line no-new-func
  return PAGE.slice(at, i + 1);
}

test('it says WORKING, and never that the agent is replying to you', () => {
  /**
   * 🔑 THE ONE CONSTRAINT ON THIS FEATURE. We can see that Claude is producing
   * output. We cannot see WHAT it is working on, and "<name> is typing" claims
   * it is composing a reply to YOU — the same row of `engine/chat.js`'s claim
   * table as "the agent received it", which that table marks never.
   *
   * ⚠️ It matters MORE here than in a chat app, not less: this box is the one
   * surface where nothing comes back at all (#175), so a person reads the line
   * as evidence rather than as decoration.
   */
  /* ⚠️ RE-POINTED WHEN THE ROOM GREW THE SAME LINE (#176): the sentence moved
     into `busyRow`, the shared builder, and this read `paintBusy`'s source —
     so it went red for a refactor that changed no behaviour, and would have
     gone GREEN for one that kept the words in paintBusy and shipped a room line
     saying something else entirely.
     🔑 So it reads the BUILDER, and the vocabulary rule below is checked over
     every function that can put words on either surface — which is the property
     the test is actually about.
     ⚠️ Still a source read, said plainly: `fn` returns text, not a callable,
     so this pins the words rather than the output. It is the same instrument
     the rest of this file uses; what changed is that it is now aimed at the
     function that holds the sentence and at all three that could reintroduce
     the claim. */
  /* ⚠️ RE-POINTED AGAIN when the room grew a GROUPED line (Josh, 2026-08-21):
     the verb became a shared constant, so `busyRow`'s source no longer contains
     the word and this went red for a refactor that changed no behaviour — the
     second time this test has been aimed at the wrong thing in one day.
     🔑 The constant IS the claim now, so that is what is pinned, and the
     vocabulary rule below covers every function that could reintroduce the
     stronger word on either surface. */
  const decl = PAGE.match(/const WORKING_VERB = '([^']+)'/);
  assert.ok(decl, 'the shared verb vanished; the two surfaces can drift again');
  assert.equal(decl[1], 'working', 'the line no longer says what it can see');
  /* And the vocabulary rule holds over the source of every function that can
     put words on either surface, so a future arm cannot introduce the claim on
     a path this render does not reach. */
  /* ⚠️ COMMENTS STRIPPED FIRST, and that is not a loophole — it is the rule
     stated correctly. What must never say "typing" is what the page EMITS. The
     comment above `paintRoomBusy` quotes Josh's reference ("Splinter, Mona
     Lisa, and Angel are typing...") precisely in order to record why we do not
     use the word, and an unstripped check called that a violation. A check that
     cannot tell a word USED from a word DISCUSSED punishes the explanation and
     would be silenced by deleting it, which is the opposite of what it is for. */
  const code = (src) => String(src).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
  for (const name of ['busyRow', 'paintBusy', 'paintRoomBusy']) {
    assert.doesNotMatch(code(fn(name)), /typing|replying|composing|answering/i,
      name + ' claims to know what the agent is working ON');
  }
  /* 🔑 AND THE STRIPPER IS PROVED, or it could be silently eating everything:
     the forbidden word in real code must still be caught. */
  assert.match(code("const x = 'is typing'; /* typing */"), /typing/,
    'the comment stripper ate the code as well, so this check certifies nothing');
  assert.doesNotMatch(code('/* is typing */ const x = 1;'), /typing/,
    'the comment stripper did not strip a comment');
});

test('only a card that positively says working produces the line', () => {
  /**
   * ⚠️ UNKNOWN SHOWS NOTHING — not working, not idle. An agent we cannot read
   * must not be rendered as either, which is the same rule as the stale badge
   * and the memory caption. So the test is on the COMPARISON, not on the
   * absence of an else-branch.
   */
  const src = fn('paintBusy');
  assert.match(src, /fresh\.state === 'working'/,
    'the line is derived from something other than a positive working state');
  assert.match(src, /!!\(fresh && /, 'a missing card no longer resolves to not-busy');
});

test('#874: the same slot also shows for auth_failed, not only for working', () => {
  /**
   * The bug this card fixes: "<name> is working…" sat in THIS exact slot,
   * unchanged, while the real terminal showed a rejected token retrying.
   * Before this fix `paintBusy` only ever compared against 'working', so an
   * auth-failed agent produced no line at all here -- silence, and silence
   * is what let the false "is working…" (from a stale prior poll, or simply
   * nothing replacing it) go unquestioned.
   */
  assert.match(fn('paintBusy'), /fresh\.state === 'auth_failed'/,
    'paintBusy still only shows this slot for working, not for an auth-failed agent');
  assert.match(fn('busyRow'), /fresh\.state === 'auth_failed'/,
    'busyRow still has no distinct line for an auth-failed agent');
  assert.match(fn('busyRow'), /sign-in isn&rsquo;t working/,
    'the auth-failed line is missing its actual words');
});

test('it is painted on open AND on the poll, off the poll’s existing lookup', () => {
  /**
   * ⚠️ ON OPEN, because painted only by the poll it is absent for up to five
   * seconds after somebody opens the page — the exact moment they are looking.
   * ⚠️ AND OFF THE POLL'S EXISTING `fresh`, because a second `find()` for the
   * same card is the one-fact-two-derivations habit this file keeps paying for.
   */
  assert.equal(PAGE.split('paintBusy(').length - 1, 3,
    'expected exactly one definition and two callers (open, poll)');
  const at = PAGE.indexOf("const fresh = data.agents.find");
  assert.notEqual(at, -1);
  assert.match(PAGE.slice(at, at + 3400), /paintBusy\(fresh,/,
    'the poll no longer paints it, or paints it from its own lookup');
  /* ⚠️ The window is 3400 chars because the block between the lookup and this
     call is largely comment; it is a bound on "same block", not a measurement
     of anything. A tighter number would fail on a comment edit. */
  /* ⚠️ THE WHOLE FUNCTION, NOT A CHARACTER WINDOW. This sliced 900 chars from
     the declaration and broke the day `openDetail` gained a comment above the
     call — a red test for an edit that changed no behaviour, and the SECOND
     time a proximity window has done that here. `fn` brace-matches the body,
     so the assertion is "openDetail paints it", which is what it always meant;
     distance was standing in for containment. */
  assert.match(fn('openDetail'), /paintBusy\(a, a\.name\)/,
    'opening the page no longer paints it');
});

test('opening an agent empties the picture picker, so it never shows another agent’s file', () => {
  /**
   * 🛑 ONE <input type="file"> IS REUSED BY EVERY AGENT'S PANEL and nothing
   * cleared it, so choosing a picture for one agent left that agent's filename
   * and thumbnail in the next one's Picture row. Josh, 2026-08-21.
   *
   * ⚠️ WHAT MADE IT MORE THAN COSMETIC: `#d-remove` sits beside that filename
   * and is not gated on the agent having a picture. A stale filename with a
   * Remove button next to it reads as "clear this selection", and pressing it
   * sends DELETE for THIS agent's real avatar — two controls an inch apart
   * describing different agents.
   *
   * 📌 The upload path was never wrong: the PUT fires on this input's `change`,
   * so a stale selection could not ride onto the wrong agent via Save.
   *
   * ⚠️ A SOURCE READ, said plainly — `fn` returns text, and executing
   * `openDetail` would need most of the panel stubbed. The behaviour itself was
   * verified in a real browser: picking a file on Angel fired exactly one
   * `PUT /api/agent/angel/avatar`, and opening April's panel showed `value`
   * empty. This pin exists so the line cannot be deleted silently.
   */
  const body = fn('openDetail');
  assert.match(body, /getElementById\('d-file'\)\.value = ''/,
    'the picture picker is no longer emptied when a panel opens');
  /* 🔑 AND IT MUST HAPPEN BEFORE THE PANEL IS FILLED IN, or a repaint could
     land between the two and show the stale name for a frame. Ordering, not
     distance: the last proximity pin in this file broke on a comment. */
  assert.ok(body.indexOf("'d-file'") < body.indexOf("'d-name'"),
    'the picker is emptied after the panel is painted');
});

test('Settings no longer claims the chat carries what an agent says', () => {
  /**
   * 🛑 THE FALSE CLAIM STATED OUTRIGHT. The Engineering-mode row read "Off by
   * default. Your chat shows what an agent says to you." — while an agent
   * cannot write into a direct thread at all (#175). A person read it, believed
   * the chat would carry the answer, and waited.
   *
   * ⚠️ IT SURVIVED BECAUSE IT IS HALF TRUE: agents do post into a project room,
   * and this screen is global, so it generalised from the case that works.
   *
   * ⚠️ AND THE ASSERTION IS SCOPED TO THE RENDERED ROW, not to the file: the
   * sentence still appears once, inside the comment that records removing it,
   * and a count of zero would force deleting the record of why.
   */
  const row = PAGE.indexOf('id="eng-row"');
  assert.notEqual(row, -1, 'the Engineering-mode row has moved');
  const end = PAGE.indexOf('</div>', PAGE.indexOf('<p class="dhint"', row));
  const rendered = PAGE.slice(row, end).replace(/<!--[\s\S]*?-->/g, ' ');

  assert.doesNotMatch(rendered, /chat shows what an agent says/,
    'the row claims the chat carries what an agent says, which is false of the direct box');
  assert.match(rendered, /Off by default/, 'the row no longer says the toggle is off by default');
  assert.match(rendered, /raw session/, 'the row no longer says what the toggle actually shows');
});

test('the reply-location line is gone, and gone rather than reworded', () => {
  /**
   * 🛑 IT SAID "Replies come back there rather than here", which this branch
   * makes false. A reworded version would be a new apology for a box that no
   * longer needs one, and the element is kept only so nothing else that touches
   * it throws.
   */
  /* ⚠️ COMMENTS STRIPPED FIRST, and the first version of this failed on the
     RECORD OF THE REMOVAL — the comments explaining why the sentence went do
     quote it, which is exactly what they are for. A check a correct
     implementation cannot satisfy is not a check, and this is the third time
     today that shape has appeared. Both comment forms, because this file
     carries HTML and JS ones. */
  const code = PAGE.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
  assert.doesNotMatch(code, /Replies come back there rather/,
    'the box still tells the person the reply is somewhere else');
  assert.doesNotMatch(code, /will see this in their own window/,
    'a reworded version of the same apology came back');
  /* ⚠️ AND THE STRIPPER NEEDS ITS OWN CONTROL, or a regex that ate the file
     would make every absence above vacuous. It was keyed on
     getElementById('d-persist'), which is gone with the persistence line
     (removed 2026-09-22); it is now keyed on getElementById('d-say'), the
     composer field, which is real code the box always sets and no comment
     stands in for. */
  assert.ok(code.includes("getElementById('d-say')"), 'the comment stripper removed code');

  /* 🛑 AND THE ELEMENT IS GONE TOO, NOT JUST HIDDEN. It sat empty for a day with
     three surviving decisions about whether to show it, and the markup comment
     above it went on explaining a sentence that no longer existed and asserting
     a limitation -- "the record has no field for a sender" -- that #175 had
     already removed. On 2026-08-22 that comment was read as ground truth and
     passed to somebody mocking the screen, who checked the code and found it
     false. A stale comment is not inert; it is a confident source. */
  assert.doesNotMatch(code, /d-reply-where/,
    'the empty element is back, and with it a place for a comment to go stale');
});

test('the Settings row can say what the chat holds again, and still does not overclaim', () => {
  /**
   * ⚠️ THE SENTENCE DROPPED THIS AFTERNOON — "Your chat shows what an agent says
   * to you" — became TRUE with this branch. It is deliberately NOT restored: it
   * was doing a reassurance job on a screen that cannot know which surface you
   * mean, and it is true of the direct box and still false of nothing else that
   * matters. Mona Lisa's ruling was to drop rather than correct, and the reason
   * she gave (the row's job is what the toggle does) did not depend on the
   * sentence being false.
   */
  const row = PAGE.indexOf('id="eng-row"');
  const end = PAGE.indexOf('</div>', PAGE.indexOf('<p class="dhint"', row));
  const rendered = PAGE.slice(row, end).replace(/<!--[\s\S]*?-->/g, ' ');
  assert.match(rendered, /raw session/, 'the row no longer says what the toggle shows');
  assert.doesNotMatch(rendered, /chat shows what an agent says/,
    'the row went back to explaining the chat instead of the toggle');
});

test('the update overlay carries the mark, and the loader never claims progress', () => {
  /**
   * 🔑 JOSH, 2026-08-21: *"right now it just goes to a black screen, a 50% black
   * overlay or whatever, and just says Updating. There is not any sort of visual
   * indication that it's updating."* He sits through this on every build.
   *
   * ⚠️ AND THE CHOICE OF LOADER IS THE POINT. The mark (the pack's K until
   * #7896, the KOSMOS orb since) loops; it never fills toward completion. A bar or a ring that
   * filled would claim to know how far along an update is, on the one screen
   * that cannot know — the same claim this app refuses everywhere else.
   *
   * 📌 A SOURCE READ, said plainly: a canvas animation cannot be asserted from
   * here. It was verified in a real browser — two samples 1.1s apart came back
   * with different pixel counts, so it draws and it moves. This pins that the
   * overlay still MOUNTS it, which is the part that could vanish silently.
   */
  /* #7896 (Josh 11-06): the update overlay is a whole-screen wait, so its mark is the KOSMOS orb, the shared
     .spin-sweep.orb-wait that KORB draws once it is in the page; KORB has nothing to fill toward either. */
  assert.match(PAGE, /kOrbWaitHtml\('upd-k', 'Updating'\)/,
    'the update overlay lost its mark and is a black screen with a word again');
  assert.match(PAGE, /getElementsByClassName\('orb-wait'\)/,
    'KORB no longer draws the whole-screen waits, so the overlay mark renders as bare dots or blank');

  /* 🛑 ONE MARK. #7896 (Josh 11-06 12:17): the orb replaced the K loader everywhere, so a K loader coming back is
     a second whole-screen mark free to disagree with the first. */
  assert.doesNotMatch(PAGE, /var K_LOAD = \[|function startKLoader\(/, 'the K loader is back beside the orb');

  /* ⚠️ AND IT MUST STAY A LOOP RATHER THAN A PROGRESS READING. If somebody ever wires it to a percentage, this is the
     line that should stop them. */
  { const at = PAGE.indexOf('const KORB = '); assert.ok(at > 0, 'KORB is not where this test reads it');
    const korb = PAGE.slice(at, PAGE.indexOf('})();', at));
    assert.doesNotMatch(korb, /percent|progress|\bpct\b/i, 'the orb has been given something to fill toward, which it cannot know'); }
});

/* #6716 review 8: the agent page's busy line no longer quotes the screen (its fold carries the quote), but the guide's
   side chat has no fold, so its failed-sign-in line must keep "last seen: ...". Runs the real busyRow. */
test('#6716: a failed sign-in quotes the screen in the side chat only, not on the agent page', () => {
  const at = PAGE.indexOf('function busyRow(');
  let d = 0; let i = PAGE.indexOf('{', at);
  for (; i < PAGE.length; i++) { if (PAGE[i] === '{') d++; else if (PAGE[i] === '}') { d--; if (d === 0) break; } }
  // eslint-disable-next-line no-new-func
  const busyRow = new Function('esc', 'discTint', 'discInk', 'initials', 'WORKING_VERB',
    PAGE.slice(at, i + 1) + '\nreturn busyRow;')((x) => String(x), () => '#000', () => '#fff', () => 'R', 'working');
  // A real card from the fleet (fixture-discipline: no hand-built cards), signed out, with its screen's own words.
  const fleet = require('./test-support/fleet');
  try {
    const row = fleet.install([fleet.agent('renet', { state: 'auth_failed' })]).agents.find((a) => a.name === 'renet');
    assert.ok(row && row.state === 'auth_failed' && String(row.stateEvidence || '').length > 0, `control: the fleet gave a signed-out card with screen text: ${JSON.stringify(row && { state: row.state, ev: row.stateEvidence })}`);
    assert.match(busyRow(row, 'Renet'), /sign-in isn&rsquo;t working/, 'control: the sign-in line is drawn');
    assert.doesNotMatch(busyRow(row, 'Renet'), /last seen/, 'the agent page quoted the screen beside its fold');
    assert.match(busyRow(row, 'Renet', { quote: true }), /last seen: &ldquo;/, 'the side chat lost the screen quote');
  } finally {
    fleet.restore();   // fixture-discipline: a fixture leaves no stub behind
  }
  assert.match(PAGE, /busyRow\(busyRowOf, who, \{ quote: true \}\)/, 'the side chat does not ask for the quote');
});
