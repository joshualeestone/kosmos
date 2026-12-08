# cutsignin-10086: a release cut prints when each Claude sign-in on the cut machine ends (kosmos#10086 item 3)

The promote's agent-online gate runs on the cut machine hours after the cut. It held on 0.8.48 (12-05), 0.8.51 and
0.8.52 (12-07) because a Claude sign-in there had ended, a date readable days ahead. Built on Splinter's ruling of
12-07 21:37 (YES, with four conditions, each tested).

## Finished looks like
`tools/release.sh` step 1h, last in step 1 and before any build, prints each sign-in's end date from the existing
reader (`tools/signin-dates.js --warn-days 2`), indented, then one line on what it means, ending "Informational only:
the cut goes on." In CI, a test run or a sandbox it prints only why it did not read.

## Conditions (Splinter 21:37) and how each is met
1. The privacy pin (tools.signin-dates-9977.test.js) gains exactly `f === 'tools/release.sh'`. The lib never names
   the reader; a test pins one naming line in release.sh, inside 1h.
2. Never refuse or stall: the step runs in `( ... ) ||`; every reader exit is swallowed; a 90 s bound kills the
   reader's process group; the home lookup has a 5 s alarm and is not run without perl; a ^C or TERM stops the
   reader and removes its temp file, and the caller's traps are put back.
3. Real cut only, fail closed: release.sh checks GITHUB_ACTIONS, CI, NODE_TEST_CONTEXT and KOSMOS_TEST_RUN before
   the lib; then the lib's check must answer exactly rc 1 with nothing printed; a HOME that is not this account's
   own home skips.
4. Stdout only: no redirect, tee, gh, kosmos post or manifest in 1h's lines.

## Files
- tools/release.sh: step 1h.
- tools/lib/cut-signin-ends.sh (new): cut_signin_real_home, cut_signin_dates_skip_reason, cut_signin_dates.
- tools.cut-signin-dates-10086.test.js (new): the conditions, each arm checked by a mutant.
- tools.signin-dates-9977.test.js: the pin's one literal.
- docs/releasing.md: one paragraph at the end of step 1.
- package.json: test:shell syntax-checks the lib.

## Rejected
- Refusing or holding the cut on a sign-in that ends soon: condition 2; the promote has the hand-check route.
- Posting the dates to the release room or the manifest: condition 4, and kosmos's logs are public.
- Reading with the cut's AGENT_WORKFORCE_HOME: it is an empty cut-only home and lists no account.

## Weakest premise
That the reader can read the keychain in a real cut, which often starts over ssh on the cut Mac. Unmeasured; if it
cannot, 1h says "could not be read" and the cut goes on. Item 3 is done only after one real cut shows its lines.
