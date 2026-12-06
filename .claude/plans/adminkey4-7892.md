# adminkey4-7892: #7892 item 2, one helper run per admin-key signature

## Why
`seadmin.signOne` read the key file's public key in one `kosmos-se pub` run and signed in a second `kosmos-se sign` run.
A key file swapped between the two runs failed the final verify (fail safe), but if the swapped file held a presence
key, the person saw a Touch ID or password prompt for a signature that was then thrown away.

## Change
- `native-se/main.swift`: `sign <keyfile> [<enrolled key hex>]`. With the fourth argument (130 lowercase hex, `04`
  prefix, else usage exit 2), the key this run loaded is compared with it after `load()` and before the signature; a
  mismatch exits 1 with "the key file holds a different key from the enrolled one" and prints nothing on stdout.
  The three-argument form is unchanged.
  What is measured is the order in the code and its output (exit 1, empty stdout). That a PRESENCE key prompts only
  at the signature, and so never for a refused key, is not measured: the tests use `none` keys (see Weakest premise).
- `engine/seadmin.js`: `signOne` makes ONE run, `sign <keyfile> <enrolled hex>`, and no `pub` run. The result is still
  verified under the enrolled key, so a helper that skipped the comparison cannot pass a wrong key. The helper's new
  sentence joins `HELPER_SAYS`, so it reaches a screen as itself.
- Tests (`engine/seadmin-7116.test.js`): the board's argv is exactly one `sign /k1 <hex>`; the real Enclave signs with
  the right key, refuses the wrong one with no stdout, and refuses malformed or extra arguments as usage.

## Measured
- All admin-key test files: 72/72 on this Mac after review, 0 skipped (the real Enclave tests ran with `none` keys).
- Mutants: Swift comparison disabled -> 2 fail; old two-run JS restored -> 2 fail.

## Not in this slice
- A presence key made from inside the app with a person at the screen (needs a person; tmux sessions get -25308).
- The console page's decoder (item 1's other half) is relay code.

## Weakest premise
Loading a presence key with an LAContext asks nothing; only the signature prompts. Stated in the existing code, not
measured with a person at the screen.

## Review round 1 (Sonnet)
- Fixed: the header usage comment in main.swift now names the optional key argument.
- Fixed: a stand-in that refuses a different key as kosmos-se does; the board turns that refusal into exactly its fixed
  sentence, with a control where the same stand-in is given the key it holds.
- Fixed (self-generated prose): deleted the comment claiming loading a key "asks nothing", which no check guards; the
  premise stays under Weakest premise above. Trimmed the JS and Swift comments to what the code does.
- What is left of the window, stated here and not in a comment: the helper reads the key file once, so a swap during
  the run changes nothing it compares; a prompt can still appear for a signature that fails later only if load() itself
  prompts, which is the weakest premise above.

## Review round 2 (Opus): NITs only (converged); four taken
- The control now asserts the exact generic sentence; a stale test title renamed; two header comments that said nothing
  calls this code yet are corrected (the bundle builds kosmos-se, build-kosmos-bundle.sh, and enrolsign.helperPath
  resolves the app's own copy).
- Version skew: the bundle compiles kosmos-se from the same tree (build-kosmos-bundle.sh), and the release freeze
  requires it in the sealed bundle and checks its code signature (its sha only when the cut passes one), so a new engine
  meets an old helper only in a developer checkout with a stale bin/kosmos-se. There an old helper given four
  arguments exits 2 (usage) and the person sees the generic sentence: it fails closed.
- Not taken: making the caller tests' stand-ins (enrolsign, handoversign) refuse a mismatched key. They test their
  callers, and seadmin's final verify under the enrolled key still guards them.

## Review round 3 (Sonnet, whole branch)
- WARNING taken: the Change section now says which half is measured and which is the unmeasured premise.
- NIT taken: the freeze claim corrected (it checks the signature; the sha only when given).

## Review round 4 (Opus, whole branch): NITs only (converged); three taken
- The helper-path rule is back in seadmin.js's header (pointing at enrolsign.helperPath): round 2's cleanup had dropped
  the rule along with the finished TODO.
- A test title no longer says "before any signature"; it says what the test checks (no signature printed).
- The serial test's stand-in loses its unreachable pub arm.
- Not taken: the caller suites' stand-ins (as in round 2).
