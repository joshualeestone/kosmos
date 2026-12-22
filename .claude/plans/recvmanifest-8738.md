# recvmanifest-8738: tests for the receiver's two manifest-content rules (kosmos#8738)

One item from #8738's receiver list: "No test makes a signed manifest that names objects outside the hand-over, or
that leaves chunks uncovered (both rules are in `receive`); making one needs a hand-crafted signed manifest."

Test only; no product code changes. Hand-over stays off behind KOSMOS_ORG_HANDOVER.

## Built

- Test `kosmos#8738: a validly signed pack whose manifest leaves a chunk uncovered, or names an object outside the
  hand-over, is refused before any chunk is fetched` in `engine/handoverrecv-8710.test.js`. It packs for real, opens
  the stored manifest with the successor's one-time key (`hr.readKey`), edits it, re-seals it with the packing key
  (`backupformat.sealManifest`) and records the new hash and size as the coordinator would. So the signature, the
  recorded hash and the packing-key history all pass, and only the manifest's content can refuse it.
- Cases: two for the coverage rule, one per half: a file naming a chunk the pack does not hold, and a chunk entry
  that is not text (`names parts it does not hold`). Three for the outside-object rule, one per half: another
  hand-over's prefix of the same length (only `startsWith` catches it), this prefix then a path out of it (only the
  plain-name test), and a value that is not text (only the type test) (`names files outside this hand-over`).
- Every refused case asserts: the refusal's sentence; that only the manifest was fetched from the store (no chunk);
  that the hand-over is ended as failed once; and that no "Handed over" Kosmos is listed.
- The two prefix variants also assert that no read request this computer sends names the outside object. That is a
  backstop: with the rule gone, the sentence and manifest-only checks fail first. It fails on its own too (checked with
  those two taken out), because the outside object is the last one the restore fetches, so a good chunk's batch, which
  lists every planned key, is asked for first.
- A control case re-seals the manifest unchanged and is received, so a refusal is the content's, not the re-seal's.

## Checks

- Perturbations, each against the committed test with only `engine/handoverrecv.js` changed and then restored:
  removing the coverage rule turns the uncovered case red; removing the outside-object rule's prefix test, its
  plain-name test or its type test each turns its own variant red first.
- `node --test engine/handoverrecv-8710.test.js engine/handoversend-8710.test.js engine/handoverseal-8764.test.js`.

## Weakest premise

That `openManifest`'s output is the same object `receive` checks (it is: `receive` opens with the same call), so an
edit there reaches the rules. Would change it: `receive` normalising the manifest before the checks.
