'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)
/**
 * The "Running on older instructions" banner survives leaving the agent's page
 * and coming back to it.
 *
 * 🛑 THE DEFECT, AS JOSH MET IT ON 2026-08-22: an empty amber bar where the
 * sentence and the Restart button had been. He opened an agent, went back to
 * the list, opened it again, and "the dialog box with the button then
 * disappeared so I couldn't access it". The banner's box was drawn; nothing was
 * in it.
 *
 * 🔑 IT TAKES THREE STATES TO SEE IT, which is why nothing here caught it. The
 * repaint helper skips writing when the html matches what it last WROTE, and
 * the clear path emptied the node without telling it -- so on the second stale
 * the comparison matched, nothing was written, and the node was un-hidden
 * empty. Stale then current, or current then stale, both look perfect.
 *
 * ⚠️ AND THE SECOND STALE MUST CARRY THE IDENTICAL STRING, which is the
 * ordinary case rather than a contrivance: the sentence is built from the
 * instruction file's edit time and the agent's start time, and neither changes
 * while somebody looks at another screen. A test that varied the timestamps
 * between the two would pass with the bug in place.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const nodePath = require('path');
const page = require('./test-support/page.js');
const fleet = require('./test-support/fleet.js');

const SCRIPT = page.scriptOf(fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8'));

/** The real `setLive` and the real `renderStale`, over one stub element. */
function panel() {
  /* 🛑 THE STUB HAS TO LINK THE TWO PROPERTIES, and the first version did not.
     A plain object with separate `innerHTML` and `textContent` fields let a
     `textContent = ''` clear leave `innerHTML` untouched -- so the test passed
     with the defect deliberately put back, because the fixture was supplying
     the very behaviour the fix provides. In a real element setting either one
     replaces the node's contents. */
  const linked = () => ({
    hidden: true,
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
    get textContent() { return this._html.replace(/<[^>]*>/g, ''); },
    set textContent(v) { this._html = String(v); },
  });
  const el = linked();
  /* #1841: the Kosmos-made stale case now paints the Instructions-tab reports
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
    (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    /* ⚠️ A REAL CARD FROM THE REAL ROUTE, not a one-field stand-in. `renderStale`
       reads only the session name off it, so a literal would do -- and that is
       exactly the reasoning `fixture-discipline` exists to refuse, because the
       next reader adds a second field and the literal is then a card the route
       never emits. */
    CARD,
  );
  return { el, reports, reportsText, reportsGo, render: fn };
}

/* One agent, so `CURRENT` is something the board would actually hold. */
const CARD = fleet.install([fleet.agent('brigitte')]).agents[0];
test.after(() => fleet.restore());

const STALE = { state: 'stale', editedAt: '2026-08-21T21:36:20Z', startedAt: '2026-08-21T21:20:38Z' };

test('the banner paints its sentence and its button the first time', () => {
  /* #1841: STALE has no wroteBy, so it is the hand-edited case -- the redesigned
     header restart card: "[name] needs to be restarted" + a [Restart] button. */
  const { el, render } = panel();
  render(STALE);
  assert.equal(el.hidden, false);
  assert.match(el.innerHTML, /needs to be restarted/);
  assert.match(el.innerHTML, /data-restart-agent/, 'the Restart button is what the person needs to reach');
});

test('a Kosmos-made stale change is the Instructions-tab working-rules section; a hand edit is the header restart card (#323, #1841)', () => {
  /**
   * #323: "Running on older instructions" in the person's ear means THEY edited
   * something, so a change Kosmos made (putting the agent on a project) was
   * reported as one the person made. #1841 (Josh, 2026-09-02) resolves this by
   * BOTH placement and wording: a Kosmos-made change (wroteBy.who === 'kosmos')
   * is a neutral "updated working rules" prompt on the Instructions tab, and a
   * hand edit is the header "needs to be restarted" card. Neither wording blames
   * the person, and the raw engine `because` is no longer rendered at all.
   */
  const { el, reports, reportsText, reportsGo, render } = panel();

  // Kosmos made it: the header clears, the reports section carries the neutral
  // working-rules prompt and the restart target.
  render({ ...STALE, wroteBy: { who: 'kosmos', because: 'Kosmos put it on Winter launch' } });
  assert.equal(el.hidden, true, 'the header banner still shows for a Kosmos-made change');
  assert.equal(reports.hidden, false, 'the working-rules section did not show for a Kosmos-made change');
  assert.match(reportsText.innerHTML, /^These are updated working rules to help <b>[^<]+<\/b> be more efficient\.$/,
    'the reports section lost its neutral wording');
  assert.doesNotMatch(reportsText.innerHTML, /older instructions|Kosmos put it on/i,
    'a change Kosmos made is still reported as the person\'s, or names the raw edit');
  assert.equal(reportsGo.dataset.restartAgent, CARD.sessionName, 'the reports button is not pointed at the agent');

  // Nobody said, or a person, or Kosmos-with-no-reason: the hand-edited header
  // card, and the reports section clears.
  for (const by of [undefined, null, { who: 'person', because: null }, { who: 'kosmos', because: null }]) {
    render({ state: 'current' });
    render({ ...STALE, wroteBy: by });
    assert.match(el.innerHTML, /needs to be restarted/, `wroteBy ${JSON.stringify(by)} changed the standing wording`);
    assert.equal(el.hidden, false, `wroteBy ${JSON.stringify(by)} hid the header card`);
    assert.equal(reports.hidden, true, `wroteBy ${JSON.stringify(by)} left the reports section showing`);
    assert.doesNotMatch(el.innerHTML, /Kosmos put it on/, `wroteBy ${JSON.stringify(by)} was attributed to Kosmos`);
  }

  // The raw engine `because` is no longer rendered anywhere, so that injection
  // surface is closed: the reports section renders only CURRENT's name (esc).
  render({ state: 'current' });
  render({ ...STALE, wroteBy: { who: 'kosmos', because: 'Kosmos put it on <b>x</b>' } });
  assert.doesNotMatch(reportsText.innerHTML, /<b>x<\/b>/, 'the raw engine sentence reached the page as markup');
});

test('leaving the page and coming back paints it again, not an empty bar', () => {
  const { el, render } = panel();
  render(STALE);
  const first = el.innerHTML;
  assert.ok(first.length > 40, 'CONTROL: the first paint wrote nothing, so the rest proves nothing');

  // Back to the list: the panel repaints for an agent whose instructions match.
  render({ state: 'current' });
  assert.equal(el.hidden, true);

  // Back into the same agent, unchanged, so the sentence is character for
  // character what it was.
  render(STALE);
  assert.equal(el.hidden, false, 'the banner is hidden when it should be showing');
  assert.equal(el.innerHTML, first,
    'the banner was shown with nothing in it: an amber bar with no sentence and no Restart button');
});

test('#3529: the unknown arm shows nothing, and still clears through the helper so the banner returns', () => {
  /* #3529 (Josh, 2026-09-23): the unknown staleness banner ("This might not be
     what the agent is actually running. Agents read this file when they start.
     We cannot tell when this agent last started.") is removed from the app on
     BOTH platforms -- it reads as broken/uncertain to a user. The arm now says
     nothing, exactly like `told`.

     📌 BUT IT MUST STILL CLEAR THROUGH setLive, which is why this test stays
     rather than being deleted. The record-safety defect this whole file guards
     against would come straight back if the unknown arm emptied the node any
     other way: a later genuine stale paint would compare against a stale record
     and write nothing, leaving an empty amber bar. So this pins both halves --
     the unknown message is gone, and a stale banner shown after it still
     paints. */
  const { el, render } = panel();
  render(STALE);
  const first = el.innerHTML;
  render({ state: 'unknown', because: 'we cannot tell when this agent last started' });
  assert.equal(el.hidden, true, 'the removed unknown staleness banner is showing again (#3529)');
  assert.doesNotMatch(el.innerHTML, /might not be what the agent is actually running/i,
    'the removed "might not be what the agent is actually running" message is back');
  render(STALE);
  assert.equal(el.hidden, false, 'the stale banner did not repaint after the unknown arm cleared it');
  assert.equal(el.innerHTML, first, 'the banner came back empty after the unknown arm cleared it');
});

test('#655/#3955: the "Kosmos updated to X" line is gone (the update window replaced it), and the row has no Not-running tile (#653)', () => {
  const fs2 = require('node:fs');
  const page = fs2.readFileSync(require('node:path').join(__dirname, 'web', 'index.html'), 'utf8');
  /* #3955 (Josh: "Kosmos updated to 6.94 ... I never cleared it out"): the lingering line and its
     slots are gone; after an update the "Kosmos has been updated" window says it once and clears. */
  for (const id of ['newsbar', 'newsbar-link', 'newsbar-text', 'newsbar-ok', 'unews-slot', 'unote-slot']) {
    assert.equal((page.match(new RegExp('id="' + id + '"', 'g')) || []).length, 0, '#' + id + ' is still in the page');
  }
  assert.doesNotMatch(page, /Kosmos updated to ' \+/, 'a painter still writes the old line');
  assert.equal((page.match(/class="newsbar"/g) || []).length, 0, 'the old full-width bar is still in the page');
  assert.equal((page.match(/id="st-off-tile"/g) || []).length, 0, 'the Not-running tile is still in the stats row');
  assert.doesNotMatch(page.slice(page.lastIndexOf('<script>')), /getElementById\('st-off/, 'a painter still writes the removed tile');
});
