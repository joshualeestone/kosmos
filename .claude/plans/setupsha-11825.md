# setupsha-11825: the installer sha beside the run id (kosmos#11825, item 3)

## Reading

A Windows fleet machine's feedback (12-24): `tools/win-staging-verify.js` refuses an installer attestation without the
installer's own sha (`--attest installer needs --for-setup-sha`), but the checklist's installer step said only "put the
run's id in your notes", so the first record attempt failed.

## The call

The checklist's installer step now names the installer sha beside the run id, and says the record needs it as
`--for-setup-sha`. `tools/windows/RELEASING.md` says the same in one line after its installer note.

Rejected: making the record accept an installer answer without the sha. The sha is what binds the answer to the
installer it was given on (kosmos#7890); dropping it would let a re-staged installer inherit an old pass.

## Weakest premise

That the operator composed their own record command rather than copying the one the checklist prints (which already
carries `--for-setup-sha`). If they copied it, the failure came from elsewhere and this line does not help. Either way
the line is true and costs one sentence.

## Tests

`tools.win-staging-verify.test.js`: the #7890 checklist test asserts the new line with the staged installer's sha.
Mutant: with the old line, the test fails.
