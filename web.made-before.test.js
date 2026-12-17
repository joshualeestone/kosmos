'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #149/#150: an agent with no launch file says "Made before Kosmos recorded
 * this" instead of "Unknown Model", and its Runs on card says the state and
 * the way in once: since #5491 the model block, which said both again, is not
 * shown for that agent.
 *
 * The server decides `neverRecorded` (tied pane, no plist: engine/status.js);
 * these pins hold the SCREEN's half: every surface splits on the flag rather
 * than re-deriving it, and the fault wording survives for the state that IS
 * a fault. Delete the flag from modelLine and the first pair goes red.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { scriptOf, liftAll } = require('./test-support/page');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = scriptOf(PAGE);

/* modelLine reads cardStOf(a).pres only to pick WHICH name wins; both states
   under test carry no name at all, so a stub answering 'off' for everything
   cannot decide the assertion. Stubbed rather than lifted because cardStOf
   drags the CARD_ST table with it, and the table is not what this test pins. */
function runModelLine(agent) {
  const src = liftAll(SCRIPT, ['modelLine']);
  const run = new Function('a', `
    const cardStOf = () => ({ pres: 'off' });
    ${src}
    return modelLine(a);
  `);
  return run(agent);
}

test('no model and no launch file reads as history; no model WITH one stays the admission', () => {
  assert.equal(runModelLine({ neverRecorded: true }), 'Made before Kosmos recorded this',
    'the never-recorded state still reads as a lookup fault');
  assert.equal(runModelLine({ neverRecorded: false, isNamedOurs: true }), 'No model recorded: set it in AI Settings',
    'the fault state was relabelled as history, which hides a breakage');
  /* An absent flag (an old server, a stranger row) must fail toward the
     admission: claiming history needs the server to have said so. */
  assert.equal(runModelLine({}), 'No model recorded',
    'a row that never carried the flag was given the history sentence');
  /* And a model name beats the flag: the sentence is only for the state with
     nothing to show. */
  assert.equal(runModelLine({ neverRecorded: true, plannedModelName: 'Claude Sonnet 5' }), 'Claude Sonnet 5',
    'a readable model was displaced by the history sentence');
});

/* #6516: the Agents LIST cell does not repeat the sentence on every row of a board set up before Kosmos; it keeps it for a
   screen reader. Any other model line, the no-model line (the fault) included, is shown as before. */
function runLmodelCell(agent) {
  const src = liftAll(SCRIPT, ['modelLine', 'tileModelLine', 'modelLineHtml', 'lmodelCell', 'esc']);   // #6716: the row's line is tileModelLine
  return new Function('a', `
    const cardStOf = () => ({ pres: 'off' });
    ${src}
    return lmodelCell(a);
  `)(agent);
}

test('#6516: the list cell keeps the never-recorded sentence for a screen reader only', () => {
  assert.equal(runLmodelCell({ neverRecorded: true }), '<span class="vh">Made before Kosmos recorded this</span>');
  // CONTROLS: the fault, and a real model, are shown as they were.
  assert.equal(runLmodelCell({ neverRecorded: false }), 'No model recorded', 'the fault state was hidden from the list');
  assert.equal(runLmodelCell({ neverRecorded: true, plannedModelName: 'Claude Sonnet 5' }), 'Claude Sonnet 5');
  assert.equal(runLmodelCell({ neverRecorded: true, plannedModelName: '<b>x</b>' }), 'Claude &lt;b&gt;x&lt;/b&gt;', 'a model name was not escaped');
});

test('#6516: the list row draws its model cell through lmodelCell, not modelLine directly', () => {
  assert.match(SCRIPT, /<div class="lmodel">\$\{lmodelCell\(a\)\}<\/div>/);
  assert.equal(/<div class="lmodel">\$\{esc\(modelLine\(a\)\)\}<\/div>/.test(SCRIPT), false, 'the list row still prints the sentence');
});

test('the memory panel says never recorded, for a running context and for a stopped row alike', () => {
  /* The engine flag rides context for a running agent; a stopped row carries
     NO context, so memoryBox synthesizes one from the row flag. Two pins:
     the wording branch itself (lifted and run), and the synthesis (checked
     structurally, because lifting memoryBox drags six dependencies whose
     table values are not what this test is about). */
  const src = liftAll(SCRIPT, ['memUnknown', 'memWhy']);
  const run = new Function('ctx', src + '\nreturn memUnknown(ctx);');
  assert.equal(run({ neverRecorded: true }).lead, 'memory was never recorded.',
    'the never-recorded memory state still greets the person with a fault sentence');
  assert.match(run({ neverRecorded: true }).aria, /Memory was never recorded/,
    'the screen-reader sentence keeps the fault framing');
  assert.equal(run({}).lead, 'memory could not be read.',
    'the fault state lost its own sentence, which hides a breakage');
  const mbAt = SCRIPT.indexOf('function memoryBox(');
  const mbEnd = SCRIPT.indexOf('const band = memBand(', mbAt);
  assert.ok(mbAt > 0 && mbEnd > mbAt, 'memoryBox or its band successor moved; re-anchor this pin');
  const mb = SCRIPT.slice(mbAt, mbEnd);
  assert.ok(/a\.context \|\| \(a\.neverRecorded/.test(mb),
    'memoryBox no longer reaches the treatment for a stopped row, whose context is absent');
  /* The stopped row's synthesized because is a PAGE-OWNED copy of the
     engine's running-row sentence, and one-sided pins let the two drift:
     changing the engine fails only the engine test. Compare the strings to
     each other, both read from source, so either side moving alone is loud. */
  const engineSrc = fs.readFileSync(path.join(__dirname, 'engine', 'status.js'), 'utf8');
  /* File-wide count-of-one, NOT a scope: a left-bounded slice would
     silently re-aim to a later occurrence; refusing on any count but one
     forces the re-anchor to be deliberate. Zero and many get their own
     messages, because they mean opposite repairs. */
  const engineHits = engineSrc.match(/because: 'made before Kosmos recorded this[^']*'/g) || [];
  assert.ok(engineHits.length > 0,
    'status.js lost the sentence entirely; the engine half of this drift pin has nothing to compare');
  assert.equal(engineHits.length, 1,
    'status.js now carries the sentence more than once; re-anchor this pin deliberately');
  const engineSentence = engineHits[0].match(/because: '(made before Kosmos recorded this[^']*)'/);
  const pageSentence = mb.match(/because: '(made before Kosmos recorded this[^']*)'/);
  assert.ok(engineSentence && pageSentence, 'one side lost the sentence entirely; re-anchor this pin');
  assert.equal(pageSentence[1], engineSentence[1],
    'the stopped note (page words) and the running note (engine words) have drifted apart');
});

test('the explainer names the way in, once, and only for the never-recorded state', () => {
  /* Text-level pins on the page: the wording ruled on card #150, the
     migration path, and the #362 reason the path is gated. Each pin anchors
     on text UNIQUE to its surface: the first version of the explainer pin
     matched the picker's sentence too, so deleting the explainer's path
     left it green while its failure message named the wrong survivor. */
  /* #5491: the model block said the state and the way in a second time, under the explainer that already does. For a
     never-recorded agent it is now hidden whole, and its repeat of the sentence is gone (an absence pin, so it cannot
     quietly come back). */
  assert.match(PAGE, /if \(modelStep\) modelStep\.hidden = neverRec \|\| oneModel;/,   // #9760, #11395: an agent whose model this page cannot change too
    'the model block is no longer hidden for a never-recorded agent, so the card says the state twice again');
  assert.doesNotMatch(PAGE, /so its model cannot change here/,
    'the model block repeats the explainer again (#5491)');
  assert.doesNotMatch(PAGE, /so there is no model to change here/,
    'the OpenAI model block repeats the explainer again (#5491)');
  /* The line about changing the model goes too, from the two painters that own those lines. */
  assert.match(PAGE, /id="d-model-restart-hint"/, 'the model restart line lost the id its hiding keys on');
  assert.equal((PAGE.match(/h\.id === 'd-model-restart-hint'/g) || []).length, 2,
    'paintProviderPicker and fillSwitchAccounts must both keep the model restart line hidden for a never-recorded agent');
  assert.match(PAGE, /waiting will not add one\. /,
    'the runs-on explainer no longer says the state is permanent');
  assert.match(PAGE, /To bring it in: stop it, then add it from Found agents in Settings/,
    'the runs-on explainer no longer names the migration path for a running agent');
  assert.match(PAGE, /To bring it in: add it from Found agents in Settings/,
    'the runs-on explainer no longer has the stopped wording, so a stopped agent is told to stop');
  assert.match(PAGE, /will not record how it starts while it runs some other way/,
    'the running-state reason (the #362 gate) is gone');
  /* The explainer element exists and starts hidden, so every OTHER agent
     shows nothing rather than a stale sentence. */
  assert.match(PAGE, /id="d-runson-why" hidden/,
    'the explainer does not start hidden, so it can linger across an agent switch');
  /* The recorded-folder sub-state: the newest wording on the branch, and
     the only branch that had zero pins until this block. The Found path is
     not claimed (that list excludes a recorded folder), the reason no path
     is offered is stated, and no tracker number leaks into user copy. */
  assert.match(PAGE, /Kosmos records where this agent lives but did not record how it starts/,
    'the recorded-folder state lost its sentence');
  assert.match(PAGE, /, so it will not start on its own\./,
    'the stopped recorded-folder arm lost its consequence clause');
  /* Since #5491 only the explainer carries this sentence (the model block that repeated it is hidden for a
     never-recorded agent), so the count is pinned at one: losing it reopens the 149 done-when, and a second copy is
     the repetition #5491 removed. */
  assert.equal((PAGE.match(/There is no control here to re-record that yet\./g) || []).length, 1,
    'the explainer lost the stated reason no path is offered (149), or the model block repeats it again (#5491)');
  /* Scoped to the two assignment regions: a page-wide quoted-string sweep
     cannot tell copy from comments (apostrophes in prose make the quotes
     span arbitrary code, measured: 168 false spans). The region END is a
     structural successor, never the first semicolon: the exact wording
     this pin exists to keep out CARRIED a semicolon inside its string, so
     a first-; cut would truncate before the leak and fail open on the
     canonical regression (proven by mutation before this anchor change). */
  for (const [label, anchor, until, inclusive] of [
    ['explainer', 'drunWhy.textContent = a.neverRecorded', 'drunWhy.hidden', false],
    /* The picker refusal's region was swept here too until #5491 hid the model block for a never-recorded agent and
       removed that copy; the absence pin above keeps it from coming back. */
  ]) {
    const at = PAGE.indexOf(anchor);
    assert.ok(at > 0, 'the ' + label + ' assignment moved; re-anchor this pin');
    const stop = PAGE.indexOf(until, at);
    assert.ok(stop > at, 'the ' + label + ' successor anchor moved; re-anchor this pin');
    const region = PAGE.slice(at, stop + (inclusive ? until.length : 0));
    assert.ok(region.length > 200, 'the ' + label + ' region collapsed; the sweep below checks almost nothing');
    assert.doesNotMatch(region, /#\d{2,}/,
      'a tracker number leaked into the ' + label + ' user copy');
    /* Surface-aware: the explainer's region must hold the sentence the count above pins. */
    assert.match(region, /There is no control here to re-record that yet\./,
      'the ' + label + ' lost its stated reason');
  }

  /* And the model-message slot is cleared at the switch moment, so one
     agent's refusal cannot stand on another's panel. Structural pin on the
     clear living in openDetail, before the paints. */
  /* Bounded by the function, not a character count: a fixed 4000-character window lost the clear when
     an unrelated line was added above it (#4550). */
  const odAt = PAGE.indexOf('function openDetail(');
  const odEnd = PAGE.indexOf('\nfunction ', odAt + 1);
  assert.ok(odAt > 0 && odEnd > odAt, 'openDetail moved');
  const od = PAGE.slice(odAt, odEnd);
  assert.ok(/getElementById\('d-model-msg'\)[\s\S]{0,120}?\.textContent = ''/.test(od),
    'openDetail no longer clears the model message, so a refusal lingers across an agent switch');
});

/* kosmos#8662: signed out, the board cannot read a model at all, so the line says the sign-out, not "Unknown Model".
   Lifted with the sign-in flags declared, as the page has them; without them (every other caller here) the typeof
   guard keeps the old lines. */
function runModelLineSignedOut(agent, flags) {
  const src = liftAll(SCRIPT, ['modelLine']);
  const run = new Function('a', 'f', `
    const cardStOf = () => ({ pres: 'off' });
    let BOARD_NEEDS_SIGNIN = f.needs === true;
    let BOARD_SIGNED_OUT = f.relay === true;
    ${src}
    return modelLine(a);
  `);
  return run(agent, flags);
}

test('kosmos#8662: signed out, an unread model says so; signed in, the old lines hold', () => {
  assert.equal(runModelLineSignedOut({}, { needs: true }), 'Signed out: sign in to see its model');
  assert.equal(runModelLineSignedOut({ neverRecorded: true }, { relay: true }), 'Signed out: sign in to see its model');
  // CONTROL: signed in, the same agents read as before.
  assert.equal(runModelLineSignedOut({}, {}), 'No model recorded');   // kosmos#8667: not ours, so no "set it in AI Settings"
  assert.equal(runModelLineSignedOut({ isNamedOurs: true }, {}), 'No model recorded: set it in AI Settings');
  assert.equal(runModelLineSignedOut({ neverRecorded: true }, {}), 'Made before Kosmos recorded this');
  // A model the board already read is still named while signed out (the page shows what it last read).
  assert.match(runModelLineSignedOut({ modelName: 'Claude Opus 5.5' }, { needs: true }), /Opus 5\.5/);
});

test('kosmos#8662: lifted without the sign-in flags (every older caller), modelLine keeps its old lines', () => {
  assert.equal(runModelLine({}), 'No model recorded');
  assert.equal(runModelLine({ neverRecorded: true }), 'Made before Kosmos recorded this');
});

/* kosmos#8662: tileModelLine names the model an earlier session ran when modelLine has nothing to name; signed out,
   modelLine's sentence is "nothing to name" too, so the model read earlier still wins on a tile or a row. */
function runTileSignedOut(agent, flags) {
  const src = liftAll(SCRIPT, ['modelLine', 'tileModelLine']);
  const run = new Function('a', 'f', `
    const cardStOf = () => ({ pres: 'off' });
    let BOARD_NEEDS_SIGNIN = f.needs === true;
    let BOARD_SIGNED_OUT = false;
    ${src}
    return tileModelLine(a);
  `);
  return run(agent, flags);
}

test('kosmos#8662: signed out, a tile still names the model an earlier session ran', () => {
  assert.match(runTileSignedOut({ earlierModelName: 'opus-5-5' }, { needs: true }), /opus-5-5/);
  // CONTROL: with no earlier model, the tile says the sign-out.
  assert.equal(runTileSignedOut({}, { needs: true }), 'Signed out: sign in to see its model');
  // CONTROL: signed in, an earlier model is named as before.
  assert.match(runTileSignedOut({ earlierModelName: 'opus-5-5' }, {}), /opus-5-5/);
});

/* kosmos#8672 (from #8662's review): every early provider return in modelLine (these runners, and these account
   providers) comes before the signed-out line, so a reorder that put the guard above any of them turns red. */
test('kosmos#8672: signed out, an agent on another runner or provider with no model still names its provider', () => {
  const cases = [
    [{ runner: 'codex' }, 'OpenAI Codex'],
    [{ runner: 'gemini' }, 'Gemini'],
    [{ runner: 'grok' }, 'Grok'],
    [{ runner: 'muse' }, 'Meta Muse'],
    [{ runner: 'antigravity' }, 'Gemini (Google subscription)'],
    [{ runner: 'codex', account: { provider: 'alibaba' } }, 'Qwen'],
    [{ runner: 'claude', account: { provider: 'deepseek' } }, 'DeepSeek'],
    [{ runner: 'claude', account: { provider: 'glm' } }, 'Z.ai GLM'],
    [{ runner: 'claude', account: { provider: 'minimax' } }, 'MiniMax'],
    [{ runner: 'claude', account: { provider: 'kimi' } }, 'Kimi'],   // #9793
    [{ runner: 'claude', account: { provider: 'bedrock' } }, 'AWS Bedrock'],   // #9760
  ];
  for (const [agent, want] of cases) {
    assert.equal(runModelLineSignedOut(agent, { needs: true }), want, JSON.stringify(agent) + ' lost its provider line while signed out');
    assert.equal(runModelLineSignedOut(agent, { relay: true }), want, JSON.stringify(agent) + ' lost its provider line under a relay sign-out');
  }
  // CONTROL: a Claude agent with no model says the sign-out, so the case above can tell the two apart.
  assert.equal(runModelLineSignedOut({ runner: 'claude' }, { needs: true }), 'Signed out: sign in to see its model');
});
