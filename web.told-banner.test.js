'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)
/**
 * The `told` verdict says nothing on the screen, and every staleness state has
 * to be given an answer by hand (#1213).
 *
 * 🛑 THE DEFECT, AS JOSH MET IT ON 2026-08-27. An amber banner on an agent's
 * page whose two halves contradicted each other:
 *
 *   "This might not be what the agent is actually running. Agents read this
 *    file when they start. Kosmos put it on Test 10, and told it on its screen."
 *
 * The headline is the `unknown` arm, whose entire job is to say WE CANNOT TELL.
 * The sentence under it is Kosmos reporting an action it performed itself and
 * confirming it delivered it. Kosmos knew exactly what had happened; it did it.
 * And the `unknown` arm carries no remedy, so there was no Restart button and
 * nothing to click, which is the rest of what he reported.
 *
 * 🔑 THE CAUSE IS A FOURTH STATE THAT NEITHER RENDERER KNEW (PigeonPete).
 * `projects.toldOverride` (#732) rewrites a `stale` verdict into `told` when the
 * edit was Kosmos's own AND the agent was told on its screen. Its own comment:
 * "it knows, and the restart button would be theatre." Both banner renderers
 * test `=== 'stale'` and fall through on everything else, and `renderStale`'s
 * fallthrough is the `unknown` arm. So a state added SPECIFICALLY to suppress an
 * unnecessary alarm rendered as the loudest alarm in the app.
 *
 * ⚠️ WHAT THIS FILE PROTECTS IS NOT THE WORDING, IT IS EXHAUSTIVENESS. The
 * table below must name an outcome for every value in `instructions.STALENESS`.
 * Add a fifth state to that object and this suite fails until somebody decides,
 * by hand, what the two renderers do with it. That is the only thing that would
 * have caught this one: the branches were fine, the vocabulary had two homes,
 * and nothing compared them.
 *
 *   node --test web.told-banner.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const nodePath = require('path');
const page = require('./test-support/page.js');
const fleet = require('./test-support/fleet.js');
const instructions = require('./engine/instructions');

const SCRIPT = page.scriptOf(fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8'));

/* One agent, so `CURRENT` is something the board would actually hold. The
   restart button reads its session name off it. */
const CARD = fleet.install([fleet.agent('brigitte')]).agents[0];
test.after(() => fleet.restore());

const ESC = (x) => String(x == null ? '' : x)
  .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The real `setLive` and the real `renderStale`, over one stub element.
    ⚠️ The two properties are LINKED, as in a real node: a stub that let a
    `textContent` clear leave `innerHTML` alone would supply the very behaviour
    the code under test is supposed to provide (web.stale-banner.test.js). */
function panel() {
  const linked = () => ({
    hidden: true,
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
    get textContent() { return this._html.replace(/<[^>]*>/g, ''); },
    set textContent(v) { this._html = String(v); },
  });
  const el = linked();
  /* #1841: the Kosmos-made stale case paints the Instructions-tab reports
     section, not the header banner, so the stub carries those elements too. */
  const reports = { hidden: true };
  const reportsText = linked();
  const reportsGo = { dataset: {} };
  const els = { 'd-instr-stale': el, 'd-instr-reports': reports, 'd-instr-reports-text': reportsText, 'd-instr-reports-go': reportsGo };
  const fn = new Function('document', 'esc', 'CURRENT', `
    ${page.lift(SCRIPT, 'threadShape')}
    ${page.lift(SCRIPT, 'refreshWhens')}
    ${page.lift(SCRIPT, 'setLive')}
    ${page.lift(SCRIPT, 'staleWords')}
    ${page.lift(SCRIPT, 'renderStale')}
    return renderStale;`)(
    { getElementById: (id) => (id in els ? els[id] : null) },
    ESC,
    CARD,
  );
  return { el, reports, reportsText, reportsGo, render: fn };
}

/** The member row's verdict cell, and the card's badge. Neither has any dep
    beyond `esc`. */
const memberCell = new Function('esc', `
  ${page.lift(SCRIPT, 'pjMemberHasIt')}
  return pjMemberHasIt;`)(ESC);
const badge = new Function('esc', 'icon', `
  ${page.lift(SCRIPT, 'staleWords')}
  ${page.lift(SCRIPT, 'staleBadge')}
  return staleBadge;`)(ESC, () => '<svg></svg>');

const KOSMOS_EDIT = { who: 'kosmos', because: 'Kosmos put it on Test 10' };
const BASE = { editedAt: '2026-08-27T20:36:20Z', startedAt: '2026-08-27T20:20:38Z' };

/* The banner as the engine composes it for a told verdict, sentence and all --
   `toldOverride` appends the trailing clause Josh photographed. */
const TOLD = { ...BASE, state: 'told', wroteBy: KOSMOS_EDIT,
  because: 'Kosmos put it on Test 10, and told it on its screen',
  toldAt: '2026-08-27T20:36:25Z' };

/**
 * What each staleness state does on each of the three surfaces.
 *
 * 🛑 EVERY VALUE IN `instructions.STALENESS` MUST HAVE A ROW HERE. That is the
 * guard, and it is the whole file: a fifth state cannot be added and quietly
 * inherit a fallthrough, because the suite fails until a person writes down
 * what it should do.
 */
const EXPECTED = {
  current: { banner: 'silent', member: 'silent', badge: 'silent' },
  stale:   { banner: 'stale',  member: 'silent', badge: 'mark'   },
  /* #3529 (Josh, 2026-09-23): the unknown BANNER is now silent -- the "This
     might not be what the agent is actually running... we cannot tell when this
     agent last started" message was removed from the app on both platforms.
     The member cell and card badge are a separate display element owned by
     #3501 (PigeonPete) and are untouched here. */
  unknown: { banner: 'silent', member: 'cannot-tell', badge: 'silent' },
  /* It knows. Nothing to say and nothing to do; see the renderer's comment for
     why this is silence rather than a calmer sentence. */
  told:    { banner: 'silent', member: 'silent', badge: 'silent' },
};

const sampleFor = (state) => {
  if (state === 'told') return TOLD;
  if (state === 'stale') return { ...BASE, state, wroteBy: KOSMOS_EDIT };
  if (state === 'unknown') return { ...BASE, state, wroteBy: null, because: 'we cannot tell when this agent last started' };
  return { ...BASE, state };
};

test('the instruments are reading the real page and the real vocabulary', () => {
  /* ⭐ A POSITIVE CONTROL BEFORE ANY ABSENCE IS CLAIMED. Every assertion below
     about a state saying NOTHING is equally satisfied by a lift that returned a
     signature, a page that failed to load, or an empty state list. */
  assert.ok(SCRIPT.length > 40000, `the page's script read back only ${SCRIPT.length} bytes`);
  assert.equal(typeof memberCell, 'function');
  assert.ok(Object.values(instructions.STALENESS).length >= 4,
    'the staleness vocabulary came back with fewer than four states, so the exhaustiveness check below has nothing to enforce');
  for (const known of ['current', 'stale', 'unknown', 'told']) {
    assert.ok(Object.values(instructions.STALENESS).includes(known), `STALENESS lost ${known}`);
  }
  /* And a loud banner really is reachable, so "silent" means something. #3529:
     the unknown arm no longer produces a banner, so the reachable-banner control
     is now the hand-edited stale case ("[name] needs to be restarted"), which is
     the loudest banner renderStale still draws. */
  const { el, render } = panel();
  render({ ...BASE, state: 'stale' });
  assert.match(el.innerHTML, /needs to be restarted/,
    'no banner could be produced at all, so no test here could show a banner\'s absence');
});

test('every staleness state has a decided outcome on every surface (#1213)', () => {
  for (const state of Object.values(instructions.STALENESS)) {
    assert.ok(EXPECTED[state],
      `staleness state '${state}' has no row in EXPECTED. A new state must be given an answer on all three surfaces by hand -- `
      + `falling through is what put the loudest banner in the app under a sentence that said Kosmos knew exactly what it had done (#1213).`);
  }
});

test('a told verdict says nothing on the agent page, and never the not-knowing headline', () => {
  const { el, render } = panel();
  /* Painted stale first, so the clear path is exercised rather than a node that
     was never filled -- the failure `web.stale-banner.test.js` records needed
     three states to appear. #1841: a HAND-edited stale (no wroteBy) is what
     fills the header `el`; a Kosmos-made one now paints the reports section, so
     it would leave `el` empty and defeat the point of this fixture. */
  const HAND_STALE = { ...BASE, state: 'stale' };
  render(HAND_STALE);
  assert.equal(el.hidden, false);
  render(TOLD);
  assert.equal(el.hidden, true, 'the told banner stayed on screen');
  assert.equal(el.innerHTML, '', 'the told banner left content behind, which is the empty-amber-bar defect');
  render(HAND_STALE);
  assert.match(el.innerHTML, /data-restart-agent/,
    'the banner did not come back after a told cleared it, so the clear went around setLive rather than through it');
});

test('the sentence Josh photographed can no longer appear under the not-knowing headline', () => {
  const { el, render } = panel();
  render(TOLD);
  const html = el.innerHTML;
  assert.doesNotMatch(html, /This might not be what the agent is actually running/);
  assert.doesNotMatch(html, /told it on its screen/,
    'the told sentence is still being printed, so the contradiction survives in some form');
  assert.doesNotMatch(html, /data-restart-agent/,
    'a Restart button on a told verdict is the theatre the engine exists to avoid');
});

test('the stale surfaces still work: Kosmos-made is the reports section, unknown is now silent (#1841, #3529)', () => {
  /* #1841: sampleFor('stale') is Kosmos-made (KOSMOS_EDIT), so it now paints the
     Instructions-tab reports section, not the header banner. The raw "Kosmos put
     it on Test 10" wording lives on only in the card badge (staleBadge), pinned
     in the badge test below; the detail surface reads the neutral working-rules
     line. #3529: the unknown arm is now silent (asserted below). */
  const { el, reports, reportsText, reportsGo, render } = panel();
  render(sampleFor('stale'));
  assert.equal(el.hidden, true, 'the header banner showed for a Kosmos-made change');
  assert.equal(reports.hidden, false, 'the working-rules section did not show for a Kosmos-made change');
  assert.match(reportsText.innerHTML, /updated working rules/, 'the reports section lost its wording');
  assert.doesNotMatch(reportsText.innerHTML, /Kosmos put it on Test 10/, 'the raw engine edit reached the detail surface');
  assert.equal(reportsGo.dataset.restartAgent, CARD.sessionName, 'the reports button is not pointed at the agent');
  /* #3529: the unknown arm now says nothing -- the banner is gone, and it still
     offers no remedy and leaves the reports section clear. */
  render(sampleFor('unknown'));
  assert.equal(el.hidden, true, 'the removed unknown staleness banner is showing again (#3529)');
  assert.doesNotMatch(el.innerHTML, /might not be what the agent is actually running/i,
    'the removed "might not be what the agent is actually running" message is back');
  assert.doesNotMatch(el.innerHTML, /data-restart-agent/, 'the unknown arm must not offer a remedy');
  assert.equal(reports.hidden, true, 'the reports section stayed up on an unknown reading');
  render(sampleFor('current'));
  assert.equal(el.hidden, true);
  assert.equal(reports.hidden, true);
});

test('the member row and the card badge agree that told needs no mark', () => {
  assert.equal(memberCell({ instructions: TOLD }), '',
    'the member row spoke for a told verdict');
  assert.equal(badge({ instructions: TOLD }), '',
    'the card drew a warning mark for an agent that has been told');
  /* The contrast, without which the two lines above pass for a broken lift. */
  assert.match(badge({ instructions: sampleFor('stale') }), /card-stale/,
    'the badge could not be produced for a genuinely stale agent, so its absence above proves nothing');
  assert.match(memberCell({ instructions: sampleFor('unknown') }), /We cannot tell whether it has this yet/,
    'the member cell could not be produced at all, so its silence above proves nothing');
});

test('the engine names told through the shared vocabulary, not a bare literal', () => {
  /* 🔑 THE ROOT CAUSE, GUARDED. `told` was introduced in engine/projects.js as a
     string literal, so engine/instructions.js's STALENESS never learned it and
     no consumer of that list could discover it. */
  const src = fs.readFileSync(nodePath.join(__dirname, 'engine', 'projects.js'), 'utf8');
  const at = src.indexOf('function toldOverride');
  assert.ok(at > -1, 'toldOverride moved or was renamed');
  const body = src.slice(at, at + 1400);
  assert.match(body, /STALENESS\.TOLD/,
    'toldOverride is naming its state with a bare literal again, which is how it stayed invisible to every reader of STALENESS');
});

/* #6180 (Josh, 10-14: "its not like a mistake to not have them assigned to a project"): being taken off its last
   project is the one Kosmos write marked quiet, and the card draws no warning triangle for it. Any other Kosmos write
   (put on a project) still draws the mark, so the quiet arm cannot pass for a broken badge. */
test('#6180: an agent taken off its last project gets no warning triangle; being put on one still does', () => {
  const off = { ...BASE, state: 'stale', wroteBy: { who: 'kosmos', because: 'Kosmos took it off its last project', quiet: true } };
  const on = { ...BASE, state: 'stale', wroteBy: { ...KOSMOS_EDIT } };
  assert.equal(badge({ instructions: off }), '', 'a quiet write (off its last project) drew a warning triangle');
  assert.match(badge({ instructions: on }), /card-stale/, 'CONTROL: a Kosmos write that is not quiet lost its mark');
  assert.match(badge({ instructions: { ...off, wroteBy: { ...off.wroteBy, quiet: false } } }), /card-stale/,
    'only quiet === true silences the mark');
});

/* #6180: the engine marks exactly that write quiet, and carries the mark from the stored record to the verdict. */
test('#6180: the off-its-last-project write is the one marked quiet, and wroteBy carries it', () => {
  const projectsSrc = fs.readFileSync(require('path').join(__dirname, 'engine', 'projects.js'), 'utf8');
  assert.match(projectsSrc, /quiet = offWriteIsQuiet\(why, toldOverride\(instructions\.staleness\(sessionName\), sessionName\)\)/, 'the off write does not ask offWriteIsQuiet');
  assert.match(projectsSrc, /because: why, \.\.\.\(quiet \? \{ quiet: true \} : \{\}\)/, 'the write does not pass the quiet mark');
  const instrSrc = fs.readFileSync(require('path').join(__dirname, 'engine', 'instructions.js'), 'utf8');
  assert.match(instrSrc, /\.\.\.\(by\.quiet === true \? \{ quiet: true \} : \{\}\)/, 'the stored record drops the quiet mark');
  assert.match(instrSrc, /\.\.\.\(rec\.quiet === true \? \{ quiet: true \} : \{\}\)/, 'wroteBy drops the quiet mark');
});

/* #6180 review 3: the agent page agrees with the card. A quiet write (taken off its last project) shows neither the
   header banner nor the "updated working rules ... Restart" section, which would call a removal a rules update. */
test('#6180: the agent page says nothing for a quiet write, and still shows a Kosmos change that is not quiet', () => {
  const { el, reports, render } = panel();
  const loud = sampleFor('stale');
  render(loud);
  assert.equal(reports.hidden, false, 'CONTROL: a Kosmos change that is not quiet lost its working-rules section');
  render({ ...loud, wroteBy: { who: 'kosmos', because: 'Kosmos took it off its last project', quiet: true } });
  assert.equal(el.hidden, true, 'a quiet write showed the header banner');
  assert.equal(reports.hidden, true, 'a quiet write showed the working-rules section, calling a removal a rules update');
});
