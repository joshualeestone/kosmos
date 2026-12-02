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
  - every status card carries `reason` (null when there is none). The key's presence is how a reader tells a board
    that sends codes from an older one.
- `server.js`: the #1903 liveness refusal on POST /api/agents adds `code: 'sign_in'`.
- The gate, on a board that sends `reason`:
  - `trust_prompt` is the wedge;
  - any other `needs_you` is a first-run refusal, whatever its words. A usage or rate limit arrives as `state:
    rate_limited`, which the gate already routes on.
- The gate on a create 400: `code: 'sign_in'` refuses. A 400 with any other code is cannot-tell, whatever its words.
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

## Tests

- `tools/test-staging-agent-online-check.sh`: six new arms on a mock board that sends codes, each with words chosen
  so that only the code can produce the expected exit:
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
- `server.create-live-1903.test.js`: the refusal's `code` is `sign_in`. Mutant verified red: the code removed.
