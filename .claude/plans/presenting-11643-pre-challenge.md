---
pre_challenge: true
method: challenge-loop
branch: presenting-11643
diff_hash: 73e36b834505a4664ee958d8c8e451935d257026997e939ea0b8ed491813379a
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T05:40:19Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary


**Merged with main 95ff95a5bd (after #11680) on 2026-12-22, proof restamped:** a clean merge, for Splinter's full local run of the 353 selected browser checks. The branch's own added and removed lines are byte-identical before and after (sha1 of the +/- lines 0907889462e2 both times, measured against base afa78988d0 and against 95ff95a5bd); main changed only context in web/index.html and docs/browser-checks/mobile-shots.js. Only diff_hash moved.

**Iterations:** 8 (the usage cap)
**Converged:** No. Stopped at the 8-round cap (Splinter's usage rule; past 8 only with an open BLOCKER, and none was open). Round 8's leftovers are on kosmos#11649, which I take next.
**Total findings:** 64 (0 BLOCKERs, 31 WARNINGs, 2 CONVENTIONs, 31 NITs; a finding raised again later is counted in each round that raised it)
**Fixed:** 49 | **Deferred:** 6 | **To follow-up card #11649, or to Mona on the PR:** 9 | **Asked (awaiting user):** 0
**Design review:** Mona Lisa (m17531): the mark opens the account menu rather than turning Presenting off; a shorter help line. Both done at 3358ab150a.

Reviewer models alternated Opus 5.5 and Sonnet 5.5, never Fable. Each round was a fresh blind agent with no access to earlier findings.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] web/index.html: 14 "redraw only if innerHTML changed" writers redraw every poll while masked (a select loses its choice, a list its focus). FIXED 3358ab150a (reads give the real text)
- [WARNING] web/index.html: the webhook link inputs were not hidden. FIXED 3358ab150a
- [WARNING] web/index.html: split-node emails, input values and placeholders get through. FIXED in part 3358ab150a (a split address loses its domain); the rest is listed as not caught
- [WARNING] web/index.html: a write built on masked text keeps it masked after off. FIXED 3358ab150a
- [NIT] invalid font shorthand on the mark. FIXED 3358ab150a
- [NIT] the plan said WeakMap. FIXED 3358ab150a
- [NIT] selector string rebuilt each time. FIXED 3358ab150a

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] web/index.html: the prune step forgot a detached masked node without restoring it, so a re-attached node stayed masked for good. FIXED 21044dd8c0
- [WARNING] web/index.html: real-text reads wrote to the page and re-masked, which could loop with another observer reading what it watches. FIXED 21044dd8c0 (built from the kept originals, no write)
- [WARNING] web/index.html: every read scanned all masked nodes. FIXED 21044dd8c0 (leaf returns at once; subtree walk past 256)
- [WARNING] web/index.html: the email pattern was quadratic on long runs. FIXED 21044dd8c0 (bounded to email's own limits)
- [WARNING] web/index.html: outerHTML and cloneNode read masked. FIXED 21044dd8c0
- [WARNING] web/index.html: a 6px blur may leave large digits legible. FIXED 21044dd8c0 (dots and blur)
- [WARNING] web/index.html: placeholders not masked. FIXED 21044dd8c0
- [WARNING] help text "Turns off when Kosmos quits" unverified. DEFERRED: true of the Mac app (fresh web view each launch, native-app/main.swift); Mona's words
- [CONVENTION] web/index.html: the menu switch leaves the menu open (#3360). Raised again in round 7 and FIXED there
- [NIT] currencies other than dollars. DEFERRED: listed as not caught
- [NIT] unit test covers only the mask. DEFERRED: restore and observer are covered by the browser check
- [NIT] no-leak assertion reads innerText only. FIXED 21044dd8c0 (attribute arms added)

#### Iteration 3
**Reviewer model:** opus
- [WARNING] web/index.html: the phone remote showed the mark with its menu hidden; pressing it did nothing. FIXED 6d862f3263
- [WARNING] web/index.html: getAttribute read masked, so a saved label written back stayed masked. FIXED 6d862f3263
- [WARNING] web/index.html: big-list innerHTML path untimed. FIXED 6d862f3263 (timed arm)
- [WARNING] plan: claimed screens the check never opens. FIXED 6d862f3263
- [NIT] empty attribute record kept the element in the map. FIXED 6d862f3263
- [NIT] @app.route and $1 in chat are masked. FIXED 6d862f3263 (pinned in a unit test as an accepted cost)
- [NIT] per-window storage. FIXED 6d862f3263 (said in the comment)
- [NIT] detached img clone loads. Raised again in round 7 and FIXED there
- [NIT] plan list numbered 1, 3, 2. FIXED 6d862f3263
- [NIT] a future observer rewriting a masked attribute would fight the mask. FIXED 6d862f3263 (said in the comment)

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] web/index.html: the clean-up swept all maps on every batch. FIXED 35aee0be85 (only after a removal; round 6 narrowed it further)
- [WARNING] web/index.html: the title, placeholder and ariaLabel properties read masked (restTitle, the room search placeholder). FIXED 35aee0be85
- [WARNING] web/index.html: email inputs and mailto hover. FIXED 35aee0be85 (email fields blurred; mailto listed as not caught)
- [NIT] apostrophe in the local part. FIXED 35aee0be85
- [NIT] the mark's CSS in three rules. FIXED 35aee0be85
- [NIT] wall-clock bound in the unit test. DEFERRED: a ReDoS would take far longer than the bound
- [NIT] custom element constructors on a copy. FIXED 35aee0be85 (comment: the board defines none)

#### Iteration 5
**Reviewer model:** opus
- [WARNING] web/index.html: the under-256 read path (the usual board) was untimed. FIXED 437c533d19
- [WARNING] web/index.html: reads that stay masked (Text.data, nodeValue, Attr.value, option.text, selection, innerText) unnamed. FIXED 437c533d19 (named; measured that nothing writes them back)
- [NIT] a copy button that selects on-screen text copies it masked. FIXED 437c533d19 (comment narrowed)
- [NIT] non-ASCII local part, $.50. FIXED 437c533d19
- [NIT] help text in a plain browser. DEFERRED: Mona's words; the comment says it
- [NIT] device codes hidden from the presenter too. FIXED 437c533d19 (said)
- [NIT] observer filter list incomplete. FIXED 437c533d19
- [CONVENTION] web/index.html: the mark's colours are not theme tokens. DEFERRED: matches .toggle.on beside it

#### Iteration 6
**Reviewer model:** sonnet
- [WARNING] docs/browser-checks/README.md: the row said the mark turns Presenting off. FIXED 869be9dd69
- [WARNING] web/index.html: option.value with no value attribute reads masked. FIXED 869be9dd69 (named; every option the board makes sets a value)
- [WARNING] web/index.html: the clean-up looped over the whole maps per removing batch. FIXED 869be9dd69 (walks only removed subtrees)
- [WARNING] web/index.html: after a reload, codes showed until the late script ran. FIXED 869be9dd69 (body marked at the top of the body)
- [WARNING] web/index.html: the phone remote shows no sign that Presenting is on. To Mona on the PR
- [NIT] comment wrapping. FIXED 869be9dd69
- [NIT] a source sweep for .data/nodeValue write-backs. To #11649 follow-up consideration, named in the comment

#### Iteration 7
**Reviewer model:** opus
- [WARNING] web/index.html: the menu switch leaving the menu open overrides Josh's 2026-09-21 ruling (#3360). FIXED 4261af3990 (it closes the menu)
- [WARNING] web/index.html: real-text copies in the page's document started loading media on every poll. FIXED 4261af3990 (inert document); check arm c8dae2b701 (20 requests without the fix, 0 with)
- [WARNING] web/index.html: .ownseal-code and .waitcodein not hidden. FIXED 4261af3990
- [NIT] removed attribute kept a stale record. FIXED 4261af3990
- [NIT] phone-remote arm passed with no menu found. FIXED 4261af3990
- [NIT] alt and ariaDescription properties. FIXED 4261af3990

#### Iteration 8
**Reviewer model:** sonnet
- [WARNING] web/index.html: one-time-code fields #stepup-code-in and #acct-code not hidden. To #11649 (first item)
- [WARNING] web/index.html: address shapes missed (&, punycode TLD, URL userinfo). To #11649
- [NIT] mark's stopPropagation and other popovers. To #11649
- [NIT] characterData observers not named. To #11649
- [NIT] placeholder example addresses masked. To #11649
- [NIT] wall-clock bounds on a loaded CI host. To #11649
- [NIT] the menu switch's hint only in title. To #11649 (ask Mona)

### Validation

The first full validation after round 7 (on c8dae2b701) FAILED: the one-line Presenting script at the top of the body was a bare `<script>`, and 51 test files lift the page's first bare `<script>` as the main script, so 447 tests could not find their functions. Fixed at 66c50d9c63 (the early script is `<script id="presenting-boot">`, like `theme-boot`); those 51 files then ran 1146 tests with 0 failures, and the Presenting browser check passed. The second (on 66c50d9c63) failed one test: web.consolidated-980 counts the body's direct children against the 42 grid rows reserved before the rail, and the early script made 43. Fixed at 2e87ef7a71 by moving the script inside #boot-cover (a full-screen spinner); the browser check's first-frame arm now reads at the element after the cover, and control C18 (the script disabled) is red on it. The final validation below ran on the head this proof names.

The third (on 74e8e6d1cf: the early script inside #boot-cover, plus per-check trailers for the seven browser checks the pre-push surface gate named, each run on the branch and passing) PASSED: 5088 tests, 5082 passed, 0 failed, 6 skipped; build passed; subdir audit passed.

### Controls

Every fix that a check covers was proven with a control: the part removed, the covering arm red, then restored. C1 to C21 over the loop (characterData off, no restore, editable skip removed, not kept on reload, no getter wrap, mark turns it off, split domain, reads writing to the page (hung the page: the loop the fix prevents), prune without restore, no dots, no getAttribute wrap, no phone-remote rule, no property wrap, clean-up never runs, email field not blurred, $.50, ASCII-only, no early script, forget does nothing, switch leaves menu open, copy in the page document).

### Test plan
- `web.presenting-11643.test.js` (9 tests) and `docs/browser-checks/render-presenting-11643.js` (Chromium and WebKit at 1280 and 390, plus a touch phone remote), both green.
- Browser checks named by the surface gate, run on this branch and green: render-plus-company-5628, render-owncode-4649, render-plus-computer-name-5995, render-grok-subscription-3391, render-plus-signin-enter-0929, render-plus-signin-3478, render-stepupwait-9852, render-federation-invite-4649, render-user-menu-3051, render-webhooks-1307, render-railkeep-9608, render-plus-bar-3837, render-phone-taps-5218, render-ownseal-4658, render-typed-allow-6590.
- Design shots for Mona: ~/work/design-shots/kosmos-11643/.
