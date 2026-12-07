# sksign-10358: a signer for the Kosmos+ service key set (kosmos#10358)

## Problem
The service key set (`service-keys.json` and `.sig`, checked by engine/servicekeys.js and tools/check-service-keys.js,
published by the coordinator, kosmos#6587 and kosmos#6596) has checkers only. Only the release key list has a signer
(tools/lib/release-keys-sign.js, #6609). So the sitting that activates #6596 and #6587 would write the set's exact bytes
and its Ed25519 signature by hand, with the recovery key on the screen.

## Plan
1. tools/lib/service-keys-sign.js, the same shape as release-keys-sign.js: the recovery private key on stdin only,
   never written; `<seq> <out-dir> <role>=<key> ...` with `--issued` for reproducing a set; kids computed, never typed.
   Done.
2. Write the set first, sign the bytes READ BACK from that file (what every verifier reads), check the pair with the
   board's own verifyServiceKeySet under temporary names, rename both into place, check again from the final names.
   Done (the read-back and the second check are Angel's review).
3. Refusals before any write: a bad seq or date, a role or key that is not one, no current or two, a duplicate, more than
   three keys, a set in the folder with this seq or higher, an unreadable set there, a .tmp from an earlier run (never
   deleted). Exit 2 for a private key that cannot be used. Done.
4. Test: reproduce kosmos-relay docs/token-format.md's service key set test vector byte for byte, signature included
   (Ed25519 is deterministic), and every refusal with the folder left as it was, each matched by its reason. Done; the
   file's count is whatever `node --test` prints, not written here.

## Not in scope
- Which out-dir the sitting uses is said in the header (engine/ for the shipped set); the coordinator's live seq is not
  read here (key-status shows it).
- Rehearsing #6596's activation with this tool is the next step on #6596, not this card.

## Weakest premise
That the token-format.md vector is the format the coordinator reads. It is the relay's own published vector and the
board's verifier already passes it; the relay's verifier is not run here (Rust, another repo).
