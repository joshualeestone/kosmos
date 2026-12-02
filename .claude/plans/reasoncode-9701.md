# reasoncode-9701: the promote's agent-online gate routes on codes, not on the board's words

Card: kosmos#9701 (from the #9700 sweep of release gates whose pass condition is wording).

## Problem

`tools/staging-agent-online-check.sh` decides HOLD (exit 2, forceable) or REFUSE (exit 1, not forceable) for a new
agent on staging by matching person-facing sentences:
- a `needs_you` card is the #2129 trust wedge if `because` contains `trust` or `folder`;
- a `needs_you` still waiting at timeout HOLDs if `because` mentions a usage or rate limit;
- a create 400 is a sign-in refusal if `error` mentions sign-in.

Those sentences are reworded for people. Rewording one turns a forceable hold into an unforceable refusal, or misses
the wedge: the 0.8.42 tunnel-gate hold was the same class.

## Call

The board names its reason with a stable code, and the gate routes on the code.
- `engine/status.js`:
  - the trust-dialog classification carries `reason: 'trust_prompt'`, and the screen-leads reconcile path keeps it;
  - every status card carries `reason` (null when there is none): the pane card, the paneless card, the win32
    outage card (a single-agent read, not on /api/status), and the server's offline row (server.js /api/status,
    `reason: null`). The key's presence is how a reader tells a board
    that sends codes from an older one.
- `engine/create.js`: `accountConnectable` names its four sign-in refusals `code: 'sign_in'`:
  - a lapsed Grok subscription;
  - an expired subscription;
  - an OpenAI sign-in not working;
  - a Claude sign-in not working.
  Its other five refusals carry `code: 'account_unusable'`:
  - a rejected key;
  - no Claude account on this computer;
  - no OpenAI sign-in on this computer;
  - a Qwen account that cannot be used;
  - a compatible account that cannot be used.
  The Qwen and compatible sentences embed the vendor's own text, which can say "sign in", so leaving them uncoded
  would leave them routed on words. Every liveness refusal therefore has a code.
- `server.js`: the #1903 liveness refusal on POST /api/agents passes the code through. The team-create route also
  calls `accountConnectable` and keeps only `because`. That is deliberate: the gate does not create through it. A
  comment at that call says so.
- The gate, on a board that sends `reason`:
  - `trust_prompt` is the wedge;
  - any other `needs_you` is a first-run refusal, whatever its words. A usage or rate limit arrives as `state:
    rate_limited`, which the gate already routes on.
- The gate on a create 400: `code: 'sign_in'` refuses. A 400 with any other code, `account_unusable` included, is
  cannot-tell, whatever its words. A 400 with no code still falls back to the words. On a current board that is a 400
  from outside the liveness check: a bad name, or createAgentInner's own refusals. One of those does mention a
  sign-in (REFUSE_MUSE_ACCOUNT, "uses the Muse sign-in on this computer") and still refuses on its words; the gate
  creates only on Claude and OpenAI, so it never sends that request.
- The word matching stays only as the fallback for a board with no `reason` key, and a 400 with no `code` (an older
  board), so a promote reading an older staging board still works.

## Rejected

- A test pinning status.js's sentences to the gate's patterns: it stops the drift, but makes every wording fix to a
  person-facing sentence a release-gate change.
- Coding all 22 `needs_you` producers: the gate distinguishes only the trust prompt from everything else, and a
  usage limit already has its own state. A code nobody reads is a second copy of the sentence with no reader to keep
  it honest.
- Holding (forceable) on an uncoded `needs_you` whose words mention a limit: that keeps a wording pass condition,
  which is the defect.

## Weakest premise

That on a current board a usage or rate limit always arrives as `rate_limited`, never as a `needs_you`. The engine's
own limit readings (Codex, Gemini quota, stream limits) all return RATE_LIMITED. The exceptions are a Gemini
non-quota question whose screen text mentions a limit, and an agent's self-report. Both now REFUSE where the words
used to HOLD. That can stop a promote the words would have let through on --force. It cannot pass a broken build.

A second, smaller cost: a coded `needs_you` that is not the trust prompt, but whose words mention trust (Codex's
"its Codex hooks are trusted and their list is still open"), used to refuse at once. It now waits out the online
window (up to 180 s) and then refuses as a first-run wedge. The exit is the same; the arm is slower. The same holds
for the Codex hook-approval prompt ("found hooks it has not been told to trust"): a real approval question, which
used to be named a trust prompt at once and is now named a first-run wedge after the window. A code of its own was
rejected for the same reason as coding all 22 producers: the gate would treat it exactly as any other needs_you.

The trust code is the pane card's. The server's offline row for a job stuck at the workspace trust wait has its own
state, `needs_trust`, and `reason: null`; the gate has no `needs_trust` arm, before or after this change.

A behaviour change on an uncoded refusal that the words used to match: "there is no OpenAI sign-in on this
computer" contains "sign-in", so it used to REFUSE (1); coded `account_unusable`, it now HOLDS (2). The gate never
reaches it: it stops before a create when an account dir is missing.

The same shift, by decision, for a dead Qwen or compatible account ("that Qwen account cannot be used: <vendor
text>"): when the vendor's text said "sign in" it used to REFUSE; coded `account_unusable`, it now HOLDS. Coding it
`sign_in` was rejected because the vendor text is not ours to classify: "cannot be used" covers a rejected key as
often as a lapsed sign-in, and calling every one a sign-in would refuse on a guess. The gate's agent arms create on
Claude and OpenAI, so it does not reach these.

Two `state: unknown` objects built by spreading a scraped reading set `reason: null`: the held-unread fallback and
the stale-sign-in re-entry. A trust code therefore never sits on an unknown card. Deferred: tools/capture-agent-card.js
neutralises unpinned strings, so a recording taken at a trust prompt would hold a placeholder for `reason`; the
committed fixture holds null, and the pin list has its own guard, so it is left for a re-capture that needs it.

The gate tells "this board sends codes" from a separate key-present flag, never from the code's value, so no code
can be mistaken for an older board.

## Tests

- `tools/test-staging-agent-online-check.sh`: six new arms on a mock board that sends codes. Five use words chosen
  so that only the code can produce the expected exit; `reason: null` idle is a parse check (a null field must not
  break the tab split) and exits 0 either way:
  - a reworded trust prompt (WEDGED, 1);
  - trust words without the code (not the wedge, 1);
  - limit words on a needs_you (no hold by words, 1);
  - `reason: null` idle (online, 0);
  - a 400 with `code: sign_in` and no sign-in words (1);
  - a 400 with another code and sign-in words (2).
  Every older-board arm stays as it was.
- `engine/status.test.js`:
  - the trust dialog's `reason`, and a control that another question is not coded as the trust prompt;
  - the code survives reconcile;
  - a real-`snapshot()` test that a card carries `reason` (`trust_prompt`, and null with the key present).
  Mutants verified red: the card field removed (1 fail), the trust code removed (3 fail).
- `engine/status.reasoncard-9701.test.js`: a pane card and a paneless card both carry `reason: null`. Mutant
  verified red: the paneless field removed. The server's offline row (`reason: null`) is not exercised by a test: it
  needs launchd state for a job with no pane.
- `engine/create.account-connectable-1903.test.js`: a lapsed Grok subscription has `code: 'sign_in'`; a rejected Grok
  key has `code: 'account_unusable'`; the dead Claude, default Claude, OpenAI and default Grok sign-ins each have
  `code: 'sign_in'`. Mutant verified red: the OpenAI code removed. The rule that every refusal has a code is stated
  in accountConnectable's header comment and pinned by a source test that reads only accountConnectable (up to the
  nearest following function): as many `code`s as `ok: false`s, at least 9, each `sign_in` or `account_unusable`,
  whatever the field order. Mutants: a code removed (red), a code outside the set (red), a refusal with its fields
  reordered (green, as intended). The gate holds on any code but `sign_in`, so a third code would change routing; the pin makes adding one
  a deliberate change to this test.
- `server.create-live-1903.test.js`: the refusal's `code` is `sign_in`. Mutant verified red: the code removed.
- `docs/browser-checks/fixtures/agent-card.json`: the golden card gains `"reason": null` after `because`, so
  `render-talk-goldencard-2519.test.js` (fixture keys equal a real `snapshot()` card's) passes. The other two readers
  of the fixture (`browser-checks-pr-select-4119`, `web.push-landing-718`) pass.
- Not tested, reasoned: a held reading that falls back to `state: unknown` ("we could not read its state") sets
  `reason: null`, so a held trust classification cannot leave `trust_prompt` on an unread card. The gate reads
  `reason` only on a `needs_you`, so this is about the field's meaning, not the gate's routing.
