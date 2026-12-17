'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * The first-run model step shows all the models, always, each at full
 * weight with its real vendor mark — replacing #262's one-prominent-row
 * plus a collapsed "More models" disclosure.
 *
 * #1040 grew the set from six to ten (adding DeepSeek, GLM, Kimi, MiniMax as
 * coming-soon rows), applying Josh's "show all the models" ruling to the new
 * providers as they arrived. Two live (Claude, OpenAI) + eight coming-soon.
 *
 * ⭐ REVERSED BY JOSH, 2026-08-25 21:08 CDT: "I want to show all of the
 * models. That's more important to me than having the button above the
 * fold. It's not like it's unreasonable to have to scroll down... we could
 * make the button show and the modal stuff could scroll behind it even."
 *
 * 🛑 #262's OWN MEASUREMENT STILL HOLDS AND IS NOT WHAT CHANGED: six full
 * rows put this card at 1003px, and Continue sits 300px below the fold at
 * 950/800/700 if the card just grows. What changed is which fix that number
 * drives. #262 hid five rows to keep Continue on-screen; the fix now is a
 * sticky footer (`#firstrun .fr-box`/`.fr-body`), so Continue stays visible
 * on every step of the wizard while the body scrolls under it — six rows and
 * an always-visible Continue are no longer in tension.
 *
 * Ruled by Mona Lisa, from the design pack's real vendor marks (#876).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const { codeOnly } = require('./test-support/code-only');

/* #2241: frPaintOpenai's connected branch renders the account line through the shared
   frCheckRow builder (same as Claude's #fr-sub). These tests eval frPaintOpenai in
   isolation, so they inject this stub; the REAL frCheckRow render (gold box, computed
   style) is proven by docs/browser-checks/render-firstrun-openai-connectbox-2241.js. */
const frCheckRowStub = (c) => '<div class="fr-check ' + c.state + '"><div class="fr-mark">✓</div>'
  + '<div><div class="fr-ctitle">' + c.title + '</div><div class="fr-cdetail">' + c.detail + '</div></div></div>';

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
/* ⚠️ THE END ANCHOR WAS `id="fr-sub"` AND CANNOT BE ANY MORE. That element
   used to sit after every provider row, so it doubled as "end of the list".
   On 2026-08-26 it moved UP, to directly under the Claude row, so the connect
   panel and the progress bar render beside the thing the person pressed
   instead of below four providers they did not (Josh's items 8, 9, 10).
   Anchoring here now would cut the slice off after Claude and quietly stop
   this file testing GPT, Gemini, Llama, Qwen or Mistral at all -- which is
   exactly what it did for one run, reporting "GPT is missing from the step".

   install-flow-9screen: the model step is now fr-pane-5 (was fr-pane-3), and the
   panes are now in NUMERIC = FILE order (1..9), so `id="fr-pane-6"` (Self
   improving) is the next pane in file order and is the slice's upper bound. The
   length guard below is what protects this: a slice that runs into the rest of
   the page fails loudly rather than passing on more text than it should. */
const STEP = PAGE.slice(PAGE.indexOf('id="fr-pane-5"'), PAGE.indexOf('id="fr-pane-6"'));

test('the step is a real slice of the model pane', () => {
  /* The whole file would satisfy every assertion below, since the slice
     upper bound accounts for six inlined vendor SVGs (~11.5k chars measured),
     not just the create form's shorter disclosure. Without this the tests
     are about the page rather than about this step.
     ⚠️ RAISED 16000 -> 18000 when the Claude install confirm was added to this
     step (its panel, its reveal contract, and the note recording the provider
     order). The bound is a drifted-anchor tripwire, not a size budget: what it
     has to catch is a slice that ran into the rest of the page, and the
     `id="create-model"` assertion below is the sharper half of that. Raise it
     again if this step legitimately grows; do NOT remove it, and do not raise
     it to a number that would swallow the create form. Measured after the
     confirm landed: ~16.4k.
     ⚠️ RAISED 24000 -> 25000 when the OpenAI key step got its approved box and
     the note recording why it carries no promise about the key (#1207). The
     slice was 24046, forty-six chars over, and the note is longer than the
     sentence it explains -- which is correct: the sentence went, the reason has
     to stay somewhere.
     📌 MEASURED HEADROOM, so the next person raising this does not have to
     re-derive it: `id="create-model"` sits 48047 chars from the slice start
     against a slice of 24046, so 25000 is 23047 chars short of swallowing the
     create form. The tripwire still trips long before it stops meaning
     anything.
     ⚠️ RAISED 25000 -> 27000 (install-flow-9screen): the model step is now
     fr-pane-5 with Mona's S5 eyebrow+h2 prepended, and the slice measures ~25.3k.
     `id="create-model"` sits 62474 chars from the slice start, so 27000 is ~35k
     short of swallowing the create form -- the tripwire still trips long before
     it stops meaning anything.
     ⚠️ RAISED 27000 -> 34000 (#1040): four more coming-soon rows (DeepSeek, GLM,
     Kimi, MiniMax), each carrying its own inlined vendor mark (DeepSeek's whale is
     ~3.5k on its own), take the slice to ~32.4k. `id="create-model"` now sits 75695
     chars from the slice start, so 34000 is ~41k short of swallowing the create
     form -- the tripwire still trips long before it stops meaning anything.
     ⚠️ RAISED 34000 -> 37000 (#2621): the first-run OpenAI step gained the
     subscription-vs-API-key picker (#fr-openai-pick) and the subscription step
     (#fr-openai-sub-step), mirroring Settings so the install offers Sign-in-with-
     ChatGPT, taking the slice to ~35.0k. `id="create-model"` still sits ~75.7k
     chars from the slice start, so 37000 is ~40k short of swallowing the create
     form -- the tripwire still trips long before it stops meaning anything.
     ⚠️ RAISED 37000 -> 40000 (#3386): the model step gained the xAI Grok coming-soon
     tile (grouped with Gemini), taking the slice to 36511 -- 489 chars under the old
     37000 ceiling, too tight to leave. `id="create-model"` now sits 98767 chars from
     the slice start, so 40000 is 58767 chars short of swallowing the create form; the
     tripwire still trips long before it stops meaning anything.
     ⚠️ RAISED 40000 -> 44000 (#3708): Grok's letter chip became the real inlined Grok
     mark, and main had already grown to 39949 (51 under the old ceiling). The slice
     measures 41109; `id="create-model"` sits 103294 chars from the slice start, so
     44000 is ~59k short of swallowing the create form.
     ⚠️ RAISED 44000 -> 49000 (#3731): Gemini and Grok each got GPT's four panels (install, choice,
     sign-in, key) directly under their own rows, replacing one shared box. The slice measures
     46213; `id="create-model"` sits 108398 chars from the slice start, so 49000 is still far
     short of swallowing the create form.
     ⚠️ RAISED 49000 -> 54000 (#3939 3c-4): the Meta row gained its hidden Connect and the Muse sign-in panel
     under it. The slice measures 49755; `id="create-model"` sits 115234 chars from the slice start, so 54000
     is still ~61k short of swallowing the create form.
     ⚠️ RAISED 54000 -> 60000 (#9760 piece 1b): the AWS Bedrock row, with Claude's mark inlined (on Bedrock the agent
     runs Claude). The slice measures 55430; `id="create-model"` sits 136795 chars from the slice start, so 60000 is
     still ~77k short of swallowing the create form. */
  assert.ok(STEP.length > 200 && STEP.length < 60000, 'the slice is ' + STEP.length + ' chars, so it is not this step');
  assert.match(STEP, /Your agents run on your own subscription/, 'the slice does not contain the model step');
  assert.ok(!STEP.includes('id="create-model"'), 'the slice ran past this step into the create form');
});

test('#3708: Grok wears its real mark and Gemini and Grok name how they connect', () => {
  // Grok's row is a full-weight vendor mark like the others, not the old "X" letter chip.
  assert.match(STEP, /<span class="llm-m pmark live" data-pmark="xai" role="img" aria-label="Grok"><svg viewBox="0 0 34 33"[^>]*><path /,
    'Grok is not wearing its inlined vendor mark');
  assert.doesNotMatch(STEP, /llm-chip/, 'a letter chip is back on the model step');
  // Each subtitle names how it connects, not 'works today': Kosmos does not install either one's
  // command line tool yet, so Connect can stop at 'not installed' on a fresh computer.
  assert.match(STEP, /<b>Grok<\/b><small>xAI &middot; subscription or API key today<\/small>/);
  assert.match(STEP, /<b>Gemini<\/b><small>Google &middot; subscription or API key today<\/small>/);
});

test('Claude stays at full weight, the one with an OAuth connect', () => {
  /* A wide window: the row now carries Claude's real inlined vendor SVG
     between the opening tag and the name, thousands of characters where an
     empty aria-hidden span used to sit. */
  assert.match(STEP, /class="llm on"[\s\S]{0,6000}<b>Claude<\/b>/,
    'the model a person can actually pick is no longer the prominent row');
  assert.match(STEP, /id="fr-llm-connect"/, 'the Connect button left the step');
});

test('OpenAI is choosable too, with its own key-entry connect', () => {
  /* #944-adjacent: OpenAI already works via Settings' pasted-key flow, so
     first-run stopped claiming otherwise. Its own reveal/submit is distinct
     from Claude's OAuth button, not a relabel of it. */
  // Anchored on OpenAI's own row start (its pmark), not just any "llm on":
  // a wide unanchored window cleared Claude's row by only ~100 chars, so a
  // modest markup shortening could have let this pass with OpenAI dimmed.
  // kosmos#10831: the row names ChatGPT (what a subscriber knows it as) and says a subscription works, as Gemini and Grok do.
  assert.match(STEP, /class="llm on"><span class="llm-m pmark live" data-pmark="openai"[\s\S]{0,4500}<b>ChatGPT<\/b><small>OpenAI &middot; subscription or API key today<\/small>/,
    'OpenAI is not shown at full weight alongside Claude');
  assert.match(STEP, /id="fr-openai-connect"/, 'the OpenAI Connect button is missing');
  assert.match(STEP, /id="fr-openai-key"/, 'the OpenAI key field is missing');
  assert.match(STEP, /id="fr-openai-go"/, 'the OpenAI Add button is missing');
  assert.match(STEP, /id="fr-openai-flow" hidden/, 'the key-entry reveal should start hidden');

  // The outcome line must live OUTSIDE the flow it reports on: the connected
  // paint hides the whole form (flow.hidden = true) and then writes here, so
  // a message inside the flow lands in a display:none subtree and the
  // aria-live announcement never fires (challenge-loop iteration 2's real
  // find). Structural check: between the flow's open tag and the message,
  // the flow's own divs must all have closed.
  const flowStart = STEP.indexOf('id="fr-openai-flow"');
  const msgStart = STEP.indexOf('id="fr-openai-msg"');
  assert.ok(flowStart !== -1 && msgStart !== -1, 'flow and message both exist');
  // #2241: slice up to the MESSAGE'S OWN opening tag, not its id, so the message
  // element's own tag (now a <div>, was a <p>) is not miscounted as a flow div.
  const msgTagStart = STEP.lastIndexOf('<', msgStart);
  const between = STEP.slice(flowStart, msgTagStart);
  const opens = (between.match(/<div\b/g) || []).length;
  const closes = (between.match(/<\/div>/g) || []).length;
  assert.ok(closes > opens,
    'the outcome line #fr-openai-msg sits inside #fr-openai-flow, where the connected paint hides it');
});

test('no disclosure survives: all eleven providers render in the open', () => {
  assert.ok(!/<details/.test(STEP), 'a collapsed disclosure came back');
  assert.ok(!/<summary/.test(STEP), 'a collapsed disclosure came back');
  for (const name of ['Claude', 'Gemini', 'Grok', 'ChatGPT', 'Llama', 'Qwen', 'Mistral', 'DeepSeek', 'GLM', 'Kimi', 'MiniMax', 'AWS Bedrock']) {
    assert.ok(STEP.includes(name), name + ' is missing from the step');
  }
  /* Nine coming-soon rows (Gemini, then #3386's Grok grouped with it, then Llama,
     Qwen, Mistral, and #1040's DeepSeek, GLM, Kimi, MiniMax), all at the same
     `.llm off` weight. OpenAI moved out of this group (#944-adjacent): it already
     works via Settings, so first-run stopped saying otherwise. #1040 added four
     more, and #3386 added Grok up front (Josh, 2026-09-21), honouring "show all the
     models"; the sticky footer already removed the fold tension six rows once created. */
  /* #3658 (Josh, 2026-09-24 17:46): Gemini and Grok connect HERE now, with the gold
     Connect, so they are `.llm on` like Claude and GPT and carry no pill. The seven
     genuinely unavailable providers stay `.llm off` and say "Coming soon", and no
     "After setup" pill survives (it said the opposite of what the row now does). */
  assert.equal((STEP.match(/class="llm off"/g) || []).length, 7,   // #5977: Qwen is available (in Settings), not Coming soon; #9760: AWS Bedrock
    'expected exactly the seven not-yet-available providers at .llm off weight');
  assert.equal((STEP.match(/class="llm on"/g) || []).length, 4,
    'expected Claude, GPT, Gemini and Grok as connectable rows');
  /* #5977: Qwen is connectable in Settings but not on this step (it needs Ollama), so its pill says where,
     and the other six still say "Coming soon". */
  assert.equal((STEP.match(/class="soon"[^>]*>Coming soon</g) || []).length, 7,
    'expected a "Coming soon" pill on each of the seven still-unavailable providers');
  assert.match(STEP, /data-pmark="qwen"(?:(?!class="llm )[\s\S])*class="soon"[^>]*>Add in Settings</,
    'the Qwen row should say it is added in Settings (#5977)');
  assert.equal((STEP.match(/After setup/g) || []).length, 0,
    'an "After setup" pill came back; Gemini and Grok connect on this step (#3658)');
});

test('every provider carries a real, inlined vendor mark', () => {
  for (const key of ['claude', 'gemini', 'openai', 'meta', 'qwen', 'mistral', 'deepseek', 'glm', 'kimi', 'minimax']) {
    const marker = new RegExp('data-pmark="' + key + '"[^>]*>\\s*<svg');
    assert.match(STEP, marker, key + ' has no inline SVG mark');
  }
  /* Claude and OpenAI are the two live marks now; the other eight are
     dimmed, and dimming is done by CSS filter (see the .pmark.dim rule)
     rather than by omitting the mark, so a vendor's real colours never leak
     through on a provider nobody can pick yet. OpenAI's own SVG is already
     solid black (no currentColor to carry a tint), so "live" for it just
     means the grayscale/opacity filter lifts, not a colour change. */
  assert.match(STEP, /class="llm-m pmark live" data-pmark="claude"/, 'Claude is not a live mark');
  assert.match(STEP, /class="llm-m pmark live" data-pmark="openai"/, 'OpenAI is not a live mark');
  /* #3658: Gemini's mark is live now (it connects here); the seven coming-soon marks stay dim. */
  assert.match(STEP, /class="llm-m pmark live" data-pmark="gemini"/, 'Gemini is not a live mark');
  assert.equal((STEP.match(/class="llm-m pmark dim"/g) || []).length, 7,   // #5977: Qwen's mark is live; #9760: AWS Bedrock wears Claude's, dimmed
    'expected all seven still-coming-soon marks to be dimmed');
  assert.match(STEP, /data-compat-tile="bedrock"><span class="llm-m pmark dim" data-pmark="claude"[^>]*>\s*<svg/, 'AWS Bedrock has no inline mark (#9760)');
  assert.match(STEP, /class="llm fr-qwen"><span class="llm-m pmark live" data-pmark="qwen"/, 'the Qwen row reads as available (live, not off)');
});

test('the tier label and its separator match the rest of the product', () => {
  /* #3658 (Josh): "kill 'Runs on this computer' ... just list all the models in a single
     uninterrupted list." Its ABSENCE is asserted, so a branch cut before this cannot
     silently bring it back (the #1214-era deletion that came back is the precedent). */
  assert.doesNotMatch(STEP, /Runs on this computer/, 'the "Runs on this computer" tier heading came back');
  assert.doesNotMatch(STEP, /class="smore-t"/, 'a tier heading came back inside the model list');
  /* The house never ships an em dash in PRODUCT-FACING TEXT (code comments
     are a different convention and use them freely, including several in
     this very step's own build comments) -- so this strips HTML comments
     before checking, the same scoping the disclosure-only slice used to get
     for free by starting past them. */
  const visible = codeOnly(STEP);
  assert.ok(!/&mdash;|—/.test(visible), 'an em dash reached text a person actually reads on this step');
  assert.match(visible, /&middot;/, 'the separator changed to something the sibling rows do not use');
});

test('the sticky footer keeps Continue on screen while the body scrolls behind it', () => {
  const boxAt = PAGE.indexOf('#firstrun .fr-box {');
  assert.notEqual(boxAt, -1, '#firstrun .fr-box rule moved; re-point this test');
  const boxRule = PAGE.slice(boxAt, PAGE.indexOf('}', boxAt));
  assert.match(boxRule, /display:\s*flex/, '.fr-box is not a flex container');
  assert.match(boxRule, /flex-direction:\s*column/, '.fr-box is not a flex column');
  assert.match(boxRule, /max-height:/, '.fr-box has no bounded height, so it can grow past the viewport again');

  const bodyAt = PAGE.indexOf('#firstrun .fr-body {');
  assert.notEqual(bodyAt, -1, '#firstrun .fr-body rule moved; re-point this test');
  const bodyRule = PAGE.slice(bodyAt, PAGE.indexOf('}', bodyAt));
  assert.match(bodyRule, /overflow-y:\s*auto/, '.fr-body no longer scrolls internally');

  const actsAt = PAGE.indexOf('#firstrun .fr-acts {');
  assert.notEqual(actsAt, -1, '#firstrun .fr-acts rule moved; re-point this test');
  const actsRule = PAGE.slice(actsAt, PAGE.indexOf('}', actsAt));
  assert.match(actsRule, /flex:\s*0 0 auto/, 'Continue\'s row can still shrink away inside the flex column');
});

test('the Connect button says Connected once it is, and stops saying it if we lose sight of that', () => {
  /**
   * 🛑 WHAT THIS IS FOR. The button was static markup reading "Connect"
   * whatever the state, directly above a verdict row that could say "A Claude
   * subscription is connected". The first person outside this team to reach
   * this screen asked Josh whether she was connected (2026-08-22). Two answers
   * on one screen, and the button is the louder one.
   *
   * ⚠️ THE SECOND HALF IS THE ONE THAT MATTERS MORE. A recheck can move from
   * connected to `unknown`, and a button still reading "Connected" is this
   * screen's cardinal sin with the states swapped: "we could not tell" must
   * never render as an answer, in either direction.
   */
  const page = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const at = page.indexOf('function frPaintSubscription(');
  assert.notEqual(at, -1, 'frPaintSubscription moved; re-point this test');
  let d = 0; let i = page.indexOf('{', page.indexOf(')', at));
  for (; i < page.length; i++) { if (page[i] === '{') d++; else if (page[i] === '}') { d--; if (!d) break; } }
  const body = page.slice(at, i + 1);

  /* The stub models the element the code actually touches. It gained
     classList/setAttribute/innerHTML when the connected state became green
     with a check rather than a relabel; a stub that lags the element under
     test turns a real change into a false failure. */
  const attrs = {};
  const classes = new Set();
  const btn = {
    textContent: 'Connect', innerHTML: 'Connect', disabled: false,
    classList: { toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); }, has: (c) => classes.has(c) },
    setAttribute: (k, v) => { attrs[k] = v; },
  };
  const els = { 'fr-llm-connect': btn, 'fr-sub': { innerHTML: '' } };
  const run = (subscription, verified) => {
    // eslint-disable-next-line no-new-func
    /* frClaudeConfirmClose joined the dependency list when the install confirm
       arrived: the painter closes the panel on every repaint, so a verdict that
       flips while it is open cannot leave a live Confirm under a green
       Connected button. The harness models it like the others. */
    /* #3326: FR_SUB_LOGIN_VERIFIED joined the list. The painter now shows the terminal
       green "Connected" only after a real login has verified the credential THIS session
       (set in frConnSettle), not from the shallow checkLive `connected` presence alone.
       Injected here so the slice sees the same global the function reads. */
    new Function('document', 'FR', 'frCheckRow', 'frActions', 'frGo', 'frRecheck', 'frClaudeConfirmClose', 'FR_SUB_LOGIN_VERIFIED',
      body + '\nfrPaintSubscription();')(
      { getElementById: (id) => els[id] || null },
      { subscription },
      () => '', () => {}, () => {}, () => {}, () => {},
      verified === true,
    );
  };

  /* #3326 (Josh option 2): the green "Connected" appears ONLY once a real login has
     succeeded this session (verified). A shallow checkLive `connected` (a credential
     that merely exists, maybe expired) must read as an ACTION, not a done tick. */
  run({ state: 'connected', plan: 'Claude Max' }, true);
  assert.match(btn.innerHTML, /Connected/, 'a verified-connected machine reads Connected');
  assert.equal(btn.disabled, true, 'verified-connected: nothing left to press');
  /* Green with a check, Josh 09:27: a greyed-out control reads as "this
     stopped working", which is the opposite of the news it is delivering. */
  assert.ok(btn.classList.has('is-connected'), 'the connected row is no longer green: disabled alone reads as deactivated');
  assert.equal(attrs['aria-disabled'], 'true', 'aria-disabled is not set, so a browse mode may skip the outcome');
  assert.match(btn.innerHTML, /aria-hidden="true"/, 'the check glyph is announced as well as the word');

  /* #3326: connected but NOT verified (the shallow checkLive presence). The button must
     stay an action so pressing it runs the real forced login -- never a "Connected" the
     user skips past onto a dead credential (the exact bug Josh hit with his neighbor). */
  run({ state: 'connected', plan: 'Claude Max' }, false);
  assert.equal(btn.innerHTML, 'Connect', 'a shallow (unverified) connected still claimed it was Connected');
  assert.equal(btn.disabled, false, 'the shallow connected disabled the button, letting sign-up finish on an unverified login');
  assert.ok(!btn.classList.has('is-connected'), 'the green stayed on an unverified connected');
  assert.equal(attrs['aria-disabled'], 'false', 'aria-disabled stayed true on an unverified connected');

  /* ⚠️ AND BACK AGAIN. Without this the test passes on a one-way change, which
     is the version that leaves "Connected" standing over "we could not tell". */
  run({ state: 'unknown', because: 'we could not read the settings' }, false);
  assert.equal(btn.innerHTML, 'Connect', 'a state we cannot read still claims it is connected');
  assert.equal(btn.disabled, false, 'the way to connect was taken away on a state that is not an answer');
  assert.ok(!btn.classList.has('is-connected'), 'the green stayed on a state that is not an answer -- the same defect the label half of this test exists to prevent');
  assert.equal(attrs['aria-disabled'], 'false', 'aria-disabled stayed true after the verdict stopped being connected');

  run({ state: 'none' }, false);
  assert.equal(btn.innerHTML, 'Connect');
  assert.equal(btn.disabled, false);
});

test('#3326: the sign-up start asks for a forced login whether or not an install was confirmed', () => {
  /* The painter above keeps the button an action until a watched login succeeds; this pins
     what pressing it sends. Without reauth, a credential the live check cannot verify answers
     connected straight away (server.connect.test.js "#1585 CONTROL"), so sign-up would never
     run a login over it. Evaluated rather than matched, so a body that only mentions reauth in
     a comment, or sets it false, fails. */
  const page = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const at = page.indexOf('async function frConnectStartConfirmed(');
  assert.notEqual(at, -1, 'frConnectStartConfirmed moved; re-point this test');
  const end = page.indexOf('\nasync function ', at + 1);
  const m = codeOnly(page.slice(at, end === -1 ? at + 6000 : end)).match(/fetch\('\/api\/connect\/start'[\s\S]*?body: JSON\.stringify\((.+?)\),\n/);
  assert.ok(m, 'the sign-up start no longer builds a body this test can read');
  const build = new Function('installConfirmed', 'return ' + m[1] + ';');
  for (const confirmed of [true, false]) {
    const body = build(confirmed);
    assert.equal(body.reauth, true, 'the sign-up start does not ask for a forced login (installConfirmed ' + confirmed + ')');
    assert.equal(body.installConfirmed, confirmed, 'the sign-up start lost its install-confirm value');
  }
});

test('frPaintOpenai marks the row Connected, told directly or by asking the machine', async () => {
  const page = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const at = page.indexOf('async function frPaintOpenai(');
  assert.notEqual(at, -1, 'frPaintOpenai moved; re-point this test');
  let d = 0; let i = page.indexOf('{', page.indexOf(')', at));
  for (; i < page.length; i++) { if (page[i] === '{') d++; else if (page[i] === '}') { d--; if (!d) break; } }
  const body = page.slice(at, i + 1);

  const makeEls = () => ({
    /* Models what the paint actually writes. It gained innerHTML and classList
       when the GPT row took the same green-with-a-check treatment as Claude's,
       two rows above it; a stub that lags the element turns a real change into
       a false failure. */
    'fr-openai-connect': (() => { const cls = new Set(); return {
      textContent: 'Connect', innerHTML: 'Connect', disabled: false, attrs: {},
      classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); }, contains: (c) => cls.has(c) },
      setAttribute(k, v) { this.attrs[k] = v; } }; })(),
    'fr-openai-flow': { hidden: false },
    /* #2241: the connected paint now writes a gold check-row into innerHTML and
       sets .fr-connbox on className (same treatment as Claude's #fr-sub); the
       not-connected/dead paths keep textContent + the dhint class. Model all three
       so the stub does not lag the element. */
    'fr-openai-msg': { textContent: '', innerHTML: '', className: 'dhint' },
    'fr-openai-key': { value: 'half-typed-key' },
  });

  // #2134: frPaintOpenai now offers Continue when OpenAI is the connected model
  // provider and Claude is not (frPaintSubscription is blind to OpenAI). It calls
  // frActions / frGo and reads FR, so the connected-path runs inject those as
  // stubs; a captured `cont` records what primary action was offered.
  const FR = { subscription: { state: 'unknown' } }; // Claude NOT connected
  let cont;
  const frActions = (primary) => { cont = primary; };
  const frGo = () => {};
  // #2241: connected paint renders through the shared frCheckRow (module-level frCheckRowStub).

  // Told directly (the Add handler's own path -- no fetch needed). The
  // message reports the ACTION, since this call is right after it happened.
  let els = makeEls();
  cont = undefined;
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', 'known', 'FR', 'frActions', 'frGo', 'frCheckRow', body + '\nreturn frPaintOpenai(known);')(
    { getElementById: (id) => els[id] || null },
    () => { throw new Error('should not have fetched -- known was supplied'); },
    { connected: true, keyTail: 'ab12', justAdded: true },
    FR, frActions, frGo, frCheckRowStub,
  );
  assert.match(els['fr-openai-connect'].innerHTML, /Connected/);
  assert.equal(els['fr-openai-connect'].disabled, true);
  assert.equal(els['fr-openai-flow'].hidden, true, 'the key form should close once connected');
  // #2241: the connected state renders the gold check-row box (same as Claude), not a plain "Added" line.
  assert.equal(els['fr-openai-msg'].className, 'fr-connbox', 'connected -> the gold check-row box, not a plain hint');
  // kosmos#10831: no authMode told (an API-key add tells 'apikey'; a caller that cannot tell tells none) reads OpenAI.
  assert.match(els['fr-openai-msg'].innerHTML, /OpenAI is connected/, 'the box reads "OpenAI is connected"');
  assert.doesNotMatch(els['fr-openai-msg'].innerHTML, /ChatGPT is connected/, 'a key connection was called a ChatGPT sign-in');
  assert.match(els['fr-openai-msg'].innerHTML, /This computer is signed in/, 'the box says the computer is signed in');
  assert.match(els['fr-openai-msg'].innerHTML, /ab12/, 'the key tail stays as a secondary detail in the box');
  assert.equal(cont && cont.label, 'Next', '#2134: a connected OpenAI account (Claude not) offers Next on the model step (Continue->Next rename)');

  // Asked the machine (pane-3 entry, nothing known yet) -- an OpenAI account
  // already exists. The message reports the STATE, not a fictional action:
  // this call did not just add anything, and must not claim it did.
  els = makeEls();
  cont = undefined;
  const fakeFetch = async () => ({ ok: true, json: async () => ({ accounts: [{ provider: 'openai', keyTail: 'cd34', connection: { state: 'connected', because: 'OpenAI confirmed this key still works' } }] }) });
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', 'FR', 'frActions', 'frGo', 'frCheckRow', body + '\nreturn frPaintOpenai();')(
    { getElementById: (id) => els[id] || null },
    fakeFetch, FR, frActions, frGo, frCheckRowStub,
  );
  assert.equal(cont && cont.label, 'Next', '#2134: an already-connected OpenAI account (Claude not) offers Next (Continue->Next rename)');
  assert.match(els['fr-openai-connect'].innerHTML, /Connected/);
  // #2241: the already-connected paint also renders the gold box (no fictional "Added" action).
  assert.equal(els['fr-openai-msg'].className, 'fr-connbox', 'already-connected -> the gold check-row box');
  assert.ok(!/Added/.test(els['fr-openai-msg'].innerHTML),
    'stepping back to this pane and forward again must not claim an Add that did not happen this visit');
  // The connected paint hides the flow, so the disclosure must say closed
  // (challenge-loop iteration 4: aria-expanded was set true on reveal and
  // never reset), and a half-typed key must not sit parked in the hidden
  // password field on this path (the justAdded path clears it on success).
  assert.equal(els['fr-openai-connect'].attrs['aria-expanded'], 'false',
    'the disclosure still claims to be expanded over a hidden flow');
  assert.equal(els['fr-openai-key'].value, '',
    'a half-typed key was left parked in the hidden field');

  // The stated contract is SAME warning copy as Settings ("a person who has
  // already done this once in Settings recognises it here") -- hold the two
  // strings identical so an edit to one screen cannot silently un-pair the
  // other (challenge-loop iteration 5).
  /* 🛑 THE PAIRING CONTRACT IS GONE, AND IT WAS DISSOLVED RATHER THAN BROKEN.
     This used to assert first-run and Settings carried IDENTICAL key copy, so
     "a person who has already done this once in Settings recognises it here".
     Josh, 2026-08-27: "We don't need this line at all for the openAI." First run
     now makes NO claim about the key, so there is nothing left to pair with and
     asserting a pairing would fail forever on a screen that is correct.
     ⚠️ THE ASSERTION IS NARROWED, NOT DROPPED. Deleting Settings' sentence is
     still caught here, and first run is pinned to carrying no promise -- if
     somebody re-adds one, it has to be a deliberate act with this test in front
     of them, which is what the original guard was protecting.
     📌 History so it is not re-derived: the copy was measured against
     `engine/openaiaccounts.js:242`, which sends the key to api.openai.com to
     validate it. The short form was untrue and the true form needed eleven words
     of qualification, so the claim was removed instead. */
  /* #2164 anchored the count on the reassurance sentence, not on "Paste an OpenAI
     API key. It stays...", because that lead is now a <b> element and the </b>
     tag sits between "key." and "It stays", so the contiguous form matches zero.
     The reassurance clause is unformatted and unique to the Settings warning
     (first run carries no such promise, asserted just below), so it still counts
     the warning exactly once and survives the formatting change. */
  // kosmos#7640: "this computer" sits in a data-cloud-copy span (a cloud machine says "your cloud machine").
  const settingsWarning = page.match(/It stays on <span data-cloud-copy="thisMachine">this computer<\/span> with the OpenAI runner[^<]*/g) || [];
  assert.equal(settingsWarning.length, 1,
    'Settings should carry exactly one key warning, and it is missing or duplicated');

  const firstRunFlow = page.match(/id="fr-openai-flow"[\s\S]*?<div class="frow">\s*<input/);
  assert.ok(firstRunFlow, 'could not find the first-run key step to check it makes no promise');
  assert.ok(!/It stays on (?:<span[^>]*>)?this computer/.test(firstRunFlow[0]),   // kosmos#7640: the span form too, or this could never fail
    'first run makes a promise about the key again; Josh removed that line deliberately (#1207)');
  assert.match(els['fr-openai-msg'].innerHTML, /is connected/, 'the connected box should still say it is connected');
  assert.match(els['fr-openai-msg'].innerHTML, /cd34/, 'the connected box names the key tail it read');
  assert.match(els['fr-openai-msg'].innerHTML, /OpenAI is connected/, 'kosmos#10831: a key row read cold names OpenAI');

  /* kosmos#10831: a ChatGPT subscription sign-in names ChatGPT, both when told directly (the subscription connect
     passes authMode 'chatgpt') and when read cold off the account row's authMode. */
  els = makeEls();
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', 'known', 'FR', 'frActions', 'frGo', 'frCheckRow', body + '\nreturn frPaintOpenai(known);')(
    { getElementById: (id) => els[id] || null },
    () => { throw new Error('should not have fetched -- known was supplied'); },
    { connected: true, authMode: 'chatgpt', justAdded: true },
    FR, frActions, frGo, frCheckRowStub,
  );
  assert.match(els['fr-openai-msg'].innerHTML, /ChatGPT is connected/, 'a ChatGPT sign-in told directly did not read "ChatGPT is connected"');
  assert.doesNotMatch(els['fr-openai-msg'].innerHTML, /OpenAI is connected/);
  els = makeEls();
  const subFetch = async () => ({ ok: true, json: async () => ({ accounts: [{ provider: 'openai', authMode: 'chatgpt', keyTail: null, connection: { state: 'connected' } }] }) });
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', 'FR', 'frActions', 'frGo', 'frCheckRow', body + '\nreturn frPaintOpenai();')(
    { getElementById: (id) => els[id] || null },
    subFetch, FR, frActions, frGo, frCheckRowStub,
  );
  assert.match(els['fr-openai-msg'].innerHTML, /ChatGPT is connected/, 'a ChatGPT sign-in read cold did not read "ChatGPT is connected"');
  assert.doesNotMatch(els['fr-openai-msg'].innerHTML, /OpenAI is connected/);

  // Asked the machine, a real answer of "nothing there" -- a DEFINITE no,
  // not an unknown, so the row must repaint back to Connect. This is the
  // reverse transition frPaintSubscription's own tests already hold Claude
  // to ("AND BACK AGAIN"); caught missing here in challenge-loop iteration 1.
  els = makeEls();
  // innerHTML too: the paint writes and the assertions read that now.
  Object.assign(els['fr-openai-connect'], { textContent: 'Connected', innerHTML: '\u2713 Connected', disabled: true });
  els['fr-openai-flow'] = { hidden: true };
  const emptyFetch = async () => ({ ok: true, json: async () => ({ accounts: [] }) });
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', body + '\nreturn frPaintOpenai();')(
    { getElementById: (id) => els[id] || null },
    emptyFetch,
  );
  assert.equal(els['fr-openai-connect'].innerHTML, 'Connect',
    'a definite empty answer must repaint back to Connect, not leave a stale Connected standing');
  assert.equal(els['fr-openai-connect'].disabled, false);

  // A read FAILURE, by contrast, is not a "no" -- the row must stay exactly
  // as it was (never turn "we could not tell" into "no", #881's contract).
  els = makeEls();
  // innerHTML too: the paint writes and the assertions read that now.
  Object.assign(els['fr-openai-connect'], { textContent: 'Connected', innerHTML: '\u2713 Connected', disabled: true });
  els['fr-openai-flow'] = { hidden: true };
  const failFetch = async () => ({ ok: false });
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', body + '\nreturn frPaintOpenai();')(
    { getElementById: (id) => els[id] || null },
    failFetch,
  );
  assert.match(els['fr-openai-connect'].innerHTML, /Connected/,
    'a failed read must not overwrite a known Connected state with a guess');

  // A ROW IS NOT A CONNECTION (challenge-loop iteration 5): a row whose
  // per-account verdict is 'none' is a key OpenAI positively rejected.
  // Painting Connected off mere row presence hid the form over a dead key
  // with no way to enter a fresh one. It must paint Connect, keep the form
  // reachable, and say why.
  els = makeEls();
  const deadFetch = async () => ({ ok: true, json: async () => ({ accounts: [{ provider: 'openai', keyTail: 'ef56', connection: { state: 'none', because: 'OpenAI did not accept this key' } }] }) });
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', body + '\nreturn frPaintOpenai();')(
    { getElementById: (id) => els[id] || null },
    deadFetch,
  );
  assert.equal(els['fr-openai-connect'].innerHTML, 'Connect',
    'a positively rejected key still wears Connected');
  assert.equal(els['fr-openai-connect'].disabled, false,
    'the way to enter a fresh key was taken away over a dead one');
  assert.match(els['fr-openai-msg'].textContent, /did not accept/,
    'the dead key should say why the row reads Connect over an account that exists');

  // And a row whose verdict is 'unknown' is could-not-tell, the same
  // honest-unknown as a failed read: leave the row exactly as it was,
  // in BOTH directions.
  els = makeEls();
  // innerHTML too: the paint writes and the assertions read that now.
  Object.assign(els['fr-openai-connect'], { textContent: 'Connected', innerHTML: '\u2713 Connected', disabled: true });
  els['fr-openai-flow'] = { hidden: true };
  const unknownFetch = async () => ({ ok: true, json: async () => ({ accounts: [{ provider: 'openai', keyTail: 'gh78', connection: { state: 'unknown', because: 'we could not check this account' } }] }) });
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', body + '\nreturn frPaintOpenai();')(
    { getElementById: (id) => els[id] || null },
    unknownFetch,
  );
  assert.match(els['fr-openai-connect'].innerHTML, /Connected/,
    'an unknown verdict must not overwrite a known Connected state');

  // SUPERSESSION (challenge-loop iteration 2's real find): the pane-entry
  // read can be slow (/api/accounts verifies each account live, up to 8s)
  // while a successful Add paints immediately. A read that started BEFORE
  // the Add must not land AFTER it and repaint the row back to Connect off
  // its pre-add answer -- that invites a second paste of the same key and a
  // duplicate account. Both calls run in ONE extraction scope so they share
  // the function's own token.
  els = makeEls();
  let releaseRead;
  const gate = new Promise((res) => { releaseRead = res; });
  const slowEmptyFetch = async () => { await gate; return { ok: true, json: async () => ({ accounts: [] }) }; };
  // #2134: the add path is connected, so frPaintOpenai reaches the Continue
  // offer, which reads FR and calls frActions/frGo -- pass the same stubs
  // declared above (Claude not connected). This case is about supersession, not
  // the actions.
  // eslint-disable-next-line no-new-func
  const both = new Function('document', 'fetch', 'known', 'FR', 'frActions', 'frGo', 'frCheckRow',
    body + '\nconst read = frPaintOpenai(); const add = frPaintOpenai(known); return Promise.all([read, add]);')(
    { getElementById: (id) => els[id] || null },
    slowEmptyFetch,
    { connected: true, keyTail: 'ab12', justAdded: true },
    FR, frActions, frGo, frCheckRowStub,
  );
  releaseRead();
  await both;
  assert.match(els['fr-openai-connect'].innerHTML, /Connected/,
    'a pre-add read resolving late repainted a just-connected row back to Connect');
  assert.equal(els['fr-openai-connect'].disabled, true);
});

test('#2134: with Claude ALSO connected, frPaintOpenai does NOT touch the actions (guard)', async () => {
  // Protects the `if (!claudeConnected)` guard: when Claude is connected it has
  // already offered its own Continue (+ "Check again" alt), and frPaintOpenai must
  // leave those alone rather than replace them with a null-alt Continue. Without
  // the guard a Claude+OpenAI user would lose the recheck alt.
  const page = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
  const at = page.indexOf('async function frPaintOpenai(');
  let d = 0; let i = page.indexOf('{', page.indexOf(')', at));
  for (; i < page.length; i++) { if (page[i] === '{') d++; else if (page[i] === '}') { d--; if (!d) break; } }
  const body = page.slice(at, i + 1);

  const els = {
    'fr-openai-connect': (() => { const cls = new Set(); return {
      textContent: 'Connect', innerHTML: 'Connect', disabled: false, attrs: {},
      classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); }, contains: (c) => cls.has(c) },
      setAttribute(k, v) { this.attrs[k] = v; } }; })(),
    'fr-openai-flow': { hidden: false },
    'fr-openai-msg': { textContent: '' },
    'fr-openai-key': { value: '' },
  };
  const FR = { subscription: { state: 'connected' } }; // Claude IS connected
  let frActionsCalled = false;
  const frActions = () => { frActionsCalled = true; };
  const frGo = () => {};
  // eslint-disable-next-line no-new-func
  await new Function('document', 'fetch', 'known', 'FR', 'frActions', 'frGo', 'frCheckRow', body + '\nreturn frPaintOpenai(known);')(
    { getElementById: (id) => els[id] || null },
    () => { throw new Error('no fetch -- known supplied'); },
    { connected: true, keyTail: 'zz99', justAdded: true },
    FR, frActions, frGo, frCheckRowStub,
  );
  assert.equal(frActionsCalled, false, 'frPaintOpenai must not touch the actions when Claude is already connected');
});

// ---------------------------------------------------------------------------
// Josh, 2026-08-26, items 8, 9 and 10 — from a live run of the connect flow.
// "the download progress bar was supposed to be up in that area where I had
// just clicked to confirm... instead it's showing below all of the models in
// the wrong spot."
// ---------------------------------------------------------------------------

test("the connect panel renders under Claude, not under the whole list", () => {
  /* One assertion for three of his items, because they were one bug with
     three symptoms: the panel, the progress bar and the connected verdict all
     render into #fr-sub, so where that element SITS decides all three. */
  const claudeRow = PAGE.indexOf('class="llm on"><span class="llm-m pmark live" data-pmark="claude"');
  const gptRow = PAGE.indexOf('class="llm on"><span class="llm-m pmark live" data-pmark="openai"');
  const panel = PAGE.indexOf('<div id="fr-sub"></div>');

  /* ⚠️ Anchored on the MARKUP, not on `data-pmark="openai"` alone. That
     attribute appears in a CSS rule far earlier in the file, and matching it
     compared a stylesheet selector against markup positions -- which reported
     the order as wrong when it was right. */
  assert.ok(claudeRow > 0 && gptRow > 0 && panel > 0, 'one of the three anchors is missing');
  assert.ok(panel > claudeRow,
    'the connect panel renders BEFORE the Claude row, so it is not beside the thing pressed');
  assert.ok(panel < gptRow,
    'the connect panel still renders after the provider rows, so pressing Confirm on Claude '
    + 'paints the progress bar and the verdict at the bottom of the screen (his items 8, 9, 10)');
});

test("the panel sits outside the confirm block, not inside it", () => {
  /* 🛑 My first attempt at the move inserted it INSIDE #fr-claude-confirm,
     because I took the first </div> after that element -- which closes the
     <div class="frow"> holding Confirm and Not now. The section stopped
     parsing and four unrelated tests went red. The confirm block is hidden
     until pressed, so a panel inside it would be invisible exactly when it
     matters. */
  const confirmId = PAGE.indexOf('id="fr-claude-confirm" class="fr-confirm"');
  const confirm = PAGE.lastIndexOf('<div', confirmId);
  const panel = PAGE.indexOf('<div id="fr-sub"></div>');
  const between = PAGE.slice(confirm, panel);
  const opens = (between.match(/<div\b/g) || []).length;
  const closes = (between.match(/<\/div>/g) || []).length;
  assert.equal(opens, closes,
    'the panel is nested inside the confirm block (' + opens + ' opens vs ' + closes
    + ' closes between them), so it would be hidden until Confirm is pressed');
});

/**
 * 🛑 TWO BUTTONS CALLED "Connect", AND A SCREEN READER HEARS ONLY THE BUTTON.
 *
 * Found by the page layer on 2026-08-27: `named-controls` failed with
 * "first run step 3: no two controls answer to the same name  Connect x2",
 * and Baron confirmed the same red would have killed his cut's 3b twenty
 * minutes later, where it would have looked like run contention.
 *
 * The rows ARE distinguishable on screen -- each carries its vendor mark,
 * `<span class="llm-m pmark" role="img" aria-label="Claude">` and the OpenAI
 * one beside it. But that name belongs to the IMAGE, not to the button, and
 * a person moving by control hears "Connect, Connect" with nothing to choose
 * between them.
 *
 * ⚠️ THE VISIBLE WORD DOES NOT CHANGE, deliberately. `aria-label` starts with
 * the visible label ("Connect Claude", not "Claude"), so WCAG 2.5.3's
 * label-in-name still holds for anyone driving the page by voice: saying
 * "click Connect" still matches.
 */
test('first run step 3: the two Connect buttons do not answer to the same name', () => {
  const step = PAGE.slice(PAGE.indexOf('id="fr-llm-connect"') - 4000,
                          PAGE.indexOf('id="fr-openai-connect"') + 4000);
  // ⚠️ PRESENCE FIRST. An absence assertion over a slice that does not contain
  // the buttons passes for the wrong reason, and this file's own end-anchor
  // comment records that exact trap one screen up.
  assert.match(step, /id="fr-llm-connect"/, 'the Claude connect button is in the slice');
  assert.match(step, /id="fr-openai-connect"/, 'the OpenAI connect button is in the slice');

  const nameOf = (id) => {
    const m = PAGE.match(new RegExp('<button[^>]*id="' + id + '"[^>]*>', ''));
    assert.ok(m, id + ' has a button tag');
    const lab = m[0].match(/aria-label="([^"]*)"/);
    return lab ? lab[1] : 'Connect';   // no aria-label => the visible word IS the name
  };
  const claude = nameOf('fr-llm-connect');
  const openai = nameOf('fr-openai-connect');

  assert.notEqual(claude, openai,
    'the two connect buttons must not answer to the same name (both were "Connect")');
  // Label-in-name: the visible word must still start the accessible name.
  assert.ok(claude.startsWith('Connect'), 'Claude button name starts with the visible word: ' + claude);
  assert.ok(openai.startsWith('Connect'), 'OpenAI button name starts with the visible word: ' + openai);
  // And each must actually say WHICH, or the names are merely different.
  assert.match(claude, /Claude/i, 'the Claude button names its provider: ' + claude);
  assert.match(openai, /OpenAI/i, 'the OpenAI button names its provider: ' + openai);
});

/**
 * The same defect at N instead of 2, found by Mona Lisa reviewing the fix above.
 *
 * The service rows build their Connect button in a LOOP from a service name, so
 * a machine with five connectors draws five buttons all answering to "Connect",
 * on a screen where the rows differ only by a heading the button does not carry.
 * ⚠️ The test above cannot see these and must not try: it pins step 3 by id, and
 * these have no ids, they are built at render time. So this one asserts the
 * RENDER SITE instead -- the only place a static test can reach them.
 * 📌 The input beside one of them already did this (`esc(name) + ' API token'`),
 * so the per-service naming pattern was established here before the button used it.
 */
test('no button whose whole label is "Connect" goes unnamed', () => {
  /* ⚠️ FOUND BY THE TEST FAILING ON THE FIXED PAGE. My first version took the
     FIRST `data-svc-connect` render site by indexOf -- and that one draws
     "Connect without installing anything", a button that is already
     distinguishable and was never the defect. It asserted against the wrong
     button and went red on code that was correct.
     ⭐ So the rule is stated as the rule instead of as two addresses: a button
     whose ENTIRE visible label is the bare word "Connect" carries no
     information on its own, so it must carry an accessible name. Buttons whose
     label already says more ("Connect without installing anything") are fine
     and this leaves them alone. */
  const bare = [...PAGE.matchAll(/<button\b[^>]*>Connect<\/button>/g)].map((m) => m[0]);
  assert.ok(bare.length >= 4, 'the bare-Connect buttons are present to be checked (found ' + bare.length + ')');
  const unnamed = bare.filter((t) => !/aria-label="/.test(t));
  assert.deepEqual(unnamed, [],
    'every button labelled only "Connect" needs an accessible name, or a screen '
    + 'reader hears the same word for all of them');
});

/* #5856 (Josh set the Play audience to 13+): Claude's terms are 18+, so the model step tells a teen who
   they can pick instead, and asks no age. The list names Meta Muse only where a person can pick it. */
test('#5856: the model step says Claude is 18+ and names who an under-18 can choose', () => {
  assert.match(STEP, /<p class="fr-age" id="fr-age"(?: data-cloud-hide)?>Claude and Gemini need you to be 18 or over, and so do API keys\. If you are under 18, choose <span id="fr-age-list">OpenAI or Grok<\/span> and sign in with your own account, with a parent's permission\. Age rules vary by country\.<\/p>/,
    'the under-18 sentence is not on the model step as written');
  assert.doesNotMatch(STEP, /\b(how old|your age|date of birth|birthday)\b/i, 'the model step asks an age, which #5856 ruled out');
});

test('#5856: frPaintMeta names Meta Muse in the under-18 list only while Muse can be picked (on, and installed: #3939)', async () => {
  const { scriptOf, lift } = require('./test-support/page');
  const src = lift(scriptOf(PAGE), 'frPaintMeta');
  const run = async (on, installed) => {
    const els = {};
    const el = () => ({ hidden: false, textContent: '', innerHTML: '', className: '', disabled: false,
      classList: { toggle() {} }, setAttribute() {}, querySelector: () => null, focus() {} });
    for (const id of ['fr-meta-row', 'fr-meta-connect', 'fr-age-list']) els[id] = el();
    els['fr-age-list'].textContent = 'unpainted';
    const document = { getElementById: (id) => els[id] || null };
    const fn = new Function('document', 'MUSE_CREATE', 'MUSE_CREATE_ASKING', 'museCreateAsk', 'frMuseCollapse', 'frCheckRow',
      src + '\nreturn frPaintMeta;')(document, { on, installed, ready: false }, null, async () => {}, () => {}, frCheckRowStub);
    await fn();
    return els['fr-age-list'].textContent;
  };
  assert.equal(await run(false, false), 'OpenAI or Grok', 'with Muse off the list must not name Meta');
  assert.equal(await run(true, false), 'OpenAI or Grok', 'Muse on by default but Muse Code not installed: Meta cannot be picked yet');
  assert.equal(await run(true, true), 'OpenAI, Grok or Meta Muse', 'with Muse on and installed the list must name Meta Muse');
});
