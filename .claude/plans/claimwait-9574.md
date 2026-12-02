# claimwait-9574: cli.claim-6946's no-send cases stop waiting 5 s for a send (kosmos#9574)

**Measured (alone on the mini).** cli.claim-6946.test.js: 33 s for 12 tests. Three tests whose `seen` records NOTHING
(two usage errors that send nothing, and the hang-up status check, which does send but passes a throwaway array its
stub cannot fill; review 1 corrected my wording) took 5.1 s each, all of it the claim() helper's `eventually(..., 5000)` waiting
for a request after the CLI had already exited. After: 19.1 s, 12/12 (the one 15.3 s test is the status check's own
`-m 15` curl limit in install/kosmos, a hot file, left alone).

**Why the wait proved nothing.** withStub pushes each request into `seen` BEFORE it answers, and the CLI's claim and
status calls wait for that answer before the CLI exits, so when the helper starts waiting, anything sent is already
recorded: a positive wait returns at once, and a negative one only sits out its timeout. The timeout is now 300 ms, a
margin for a send the CLI might ever make without waiting for its answer.

**Still able to fail.** A mutant install/kosmos that POSTs to /api/react in the usage-error path, then prints the usage
and exits 2: the "no post id ... sends nothing" test goes red in 86 ms.

**Rejected.** A test setting for the status check's 15 s curl limit (install/kosmos, hot; one test, 14 s). Removing the
wait entirely (it would make a future fire-and-forget send invisible).

**Weakest premise.** That no claim path sends without waiting for the answer. The mutant shows a synchronous send is
caught; a background send finishing after 300 ms would not be.
