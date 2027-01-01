# poolmode-10544 c2c: mutants run by hand (Build 01-01)

Each mutant was applied to the engine, the named test run alone (`node --test --test-name-pattern`), the result read
from its exit code and fail count, and the file restored byte for byte (the runner asserts it) before the next. After
the runs `git diff --stat` showed only the intended files. "red seen" is whether the check failed with the mutant in.

| check | mutant | red seen | run |
|---|---|---|---|
| C1 | lastSealed refusal dropped | yes | rc 1, 1 of 1 failed |
| C1 | pool.bucket read before the object check | yes | rc 1, 1 of 1 failed |
| C1 | a clock read before the refusals | yes | rc 1, 1 of 1 failed |
| C3 | owner from org and ctx.snapshot | yes | rc 1, 1 of 1 failed |
| C4 | table read before the pre-checks (statOf called) | yes | rc 1, 1 of 1 failed |
| C4 | precheck with fallThrough true | yes | rc 1, 1 of 1 failed |
| C4 | index checks skipped in pool mode | yes | rc 1, 1 of 1 failed |
| C4 | allowance reads 0 for the index in pool mode | yes | rc 1, 1 of 1 failed |
| C5 | an /extend sent before the gate | yes | rc 1, 1 of 1 failed |
| C6 | a null worstCase count accepted | yes | rc 1, 1 of 1 failed |
| C6 | a go with no remaining accepted | yes | rc 1, 1 of 1 failed |
| C7 | predictFiles input check dropped | yes | rc 1, 1 of 1 failed |
| C7 | keyCache seed without keys | yes | rc 1, 1 of 1 failed |
| C8 | charge after sending | NO on the first run; yes after the threw arm was added (see Build 01-01) | rerun: rc 1, 1 of 1 failed |
| C8 | no refund | yes | rc 1, 1 of 1 failed |
| C8 | pre-charge from the rows' shortNames | yes | rc 1, 1 of 1 failed |
| C9 | <= in place of < | yes | rc 1, 1 of 1 failed |
| C9 | a lapsed lock left out | yes | rc 1, 1 of 1 failed |
| C9 | no dedup | yes | rc 1, 1 of 1 failed |
| C10 | storeBatch not given the pass's bucket | yes | rc 1, 1 of 1 failed |
| C10 | storeBatch's bucket read once before the walk | yes | rc 1, 1 of 1 failed |
| C11 | not-allProved row B included | yes | rc 1, 1 of 1 failed |
| C11 | the pass figure not taken (gate figure kept) | yes | rc 1, 1 of 1 failed |
| C11 | null remaining in the no-short arm | yes | rc 1, 1 of 1 failed |
| C11 | no reported Set for names | NO: equivalent (demotedHere reports a file once); both guards removed: yes | see the rows below |
| C11 | reported keyed by path only | yes | rc 1, 1 of 1 failed |
| C12 | remaining required in a re-gate | yes | rc 1, 1 of 1 failed |
| C12 | a re-gate's remaining adopted | yes | rc 1, 1 of 1 failed |
| C12 | a throwing re-gate not caught | yes | rc 1, 1 of 1 failed |
| C13 | the walk charging against the gate's worst case | yes | rc 1, 1 of 1 failed |
| C14 | the re-gate after the storeBatch call | yes | rc 1, 1 of 1 failed |
| C14 | a tag-based demotion in place of the names test | yes | rc 1, 1 of 1 failed |
| C14 | the last answer's remaining taken as is | yes | rc 1, 1 of 1 failed |
| C14 | no roomLeft after a re-gate | yes | rc 1, 1 of 1 failed |
| C14 | lowLeft alone after a re-gate (round-3 form) | NO on the first run; yes after arm (f2) was added | rerun: rc 1, 1 of 1 failed |
| C14 | a re-gate may only lower worstCase (min) | yes | rc 1, 1 of 1 failed |
| C14 | chargeAtRemaining copied after storeBatch returns | yes | rc 1, 1 of 1 failed |
| C14 | the seed left null, roomLeft skipped on null | yes | rc 1, 1 of 1 failed |
| C15 | the item holds the subarray | yes | rc 1, 1 of 1 failed |
| C16 | keyCharge in pool mode | yes | rc 1, 1 of 1 failed |
| C17 | the catch not adding the pool default (threw) | yes | rc 1, 1 of 1 failed |
| C17 | endOf without moved | NO on the P1 endings test (stand-ins); yes on C10 and C32 (the real pass) | see the rows below |
| C17 | the chunks loop left in pool mode | yes | rc 1, 1 of 1 failed |
| C17 | nothing judged on chunks.length | yes | rc 1, 1 of 1 failed |
| C17 | the fixed sentence only on c2c's own endings | yes | rc 1, 1 of 1 failed |
| C17 | the wrapper moving only because | yes | rc 1, 1 of 1 failed |
| C17 | a four-key list in place of the allowlist | yes | rc 1, 1 of 1 failed |
| C17 | the default merged over state.pool unstripped | yes | rc 1, 1 of 1 failed |
| C18 | state.bucket set from the pool answer | yes | rc 1, 1 of 1 failed |
| C18 | run.charge a separate object | yes | rc 1, 1 of 1 failed |
| C18 | the default replacing state.pool | yes | rc 1, 1 of 1 failed |
| C19 | demotedOnce not seeded | yes | rc 1, 1 of 1 failed |
| C20 | demotedBefore not passed (a fresh empty Set) | yes | rc 1, 1 of 1 failed |
| C20 | the lock from the wrong field | yes | rc 1, 1 of 1 failed |
| C20 | the weekly seal left in pool mode | yes | rc 1, 1 of 1 failed |
| C20 | extendPass given floor - 2 | yes | rc 1, 1 of 1 failed |
| C20 | storeBatch given floor - 2 | yes | rc 1, 1 of 1 failed |
| C21 | fileFor per call | yes | rc 1, 1 of 1 failed |
| C22 | the probe file write restored | yes | rc 1, 1 of 1 failed |
| C22 | the reader without the template-literal form | yes | rc 1, 1 of 1 failed |
| C23 | a top-level require of backuppooltable from backuppoolwalk | yes | rc 1, 1 of 1 failed |
| C24 | snapshotStep passing a pool | yes | rc 1, 1 of 1 failed |
| C25 | pool mode skipping pushEntry | yes | rc 1, 1 of 1 failed |
| C26 | fits() reading 0 for the index in pool mode | yes | rc 1, 1 of 1 failed |
| C27 | no refund on the regrant's unreached refusal | yes | rc 1, 1 of 1 failed |
| C27 | late never true | yes | rc 1, 1 of 1 failed |
| C28 | the weekly index reuse left in pool mode | yes | rc 1, 1 of 1 failed |
| C29 | no check after the gate | yes | rc 1, 1 of 1 failed |
| C29 | the null skipped (no roomLeft when the pass had no figure) | yes | rc 1, 1 of 1 failed |
| C29 | no check after the re-gate | yes | rc 1, 1 of 1 failed |
| C29 | the check against the gate's weeklyCost | yes | rc 1, 1 of 1 failed |
| C29 | extendPass without the between-batch check | yes | rc 1, 1 of 1 failed |
| C29 | the round-5 lowLeft form | yes | rc 1, 1 of 1 failed |
| C29 | the batch subtracted from bytes too | yes | rc 1, 1 of 1 failed |
| C29 | the D16 stop before the 403 test | yes | rc 1, 1 of 1 failed |
| C29 | storeBatch not passing weeklyCost to its extendPass | yes | rc 1, 1 of 1 failed |
| C29 | no roomLeft between storeBatch calls | yes | rc 1, 1 of 1 failed |
| C30 | bucketPrefix copied only from ok answers | yes | rc 1, 1 of 1 failed |
| C31 | storeBatch returning no demoted | yes | rc 1, 1 of 1 failed |
| C31 | demotions taken only from ok answers | yes | rc 1, 1 of 1 failed |
| C31 | demotedBefore not subtracted | yes | rc 1, 1 of 1 failed |
| C32 | the in-walk extend forwarding without moved | yes | rc 1, 1 of 1 failed |
| C32 | refused without moved | yes | rc 1, 1 of 1 failed |
| C32 | the re-gate awaited bare | yes, red by timeout (the run never answered; killed by hand after 7 min, and again with --test-timeout=60000 after 6 min, since the fake bucket keeps the process open) | no pass line |
| C32 | no deadline check after the gate | yes | rc 1, 1 of 1 failed |
| C34 | the names test limited to allProved rows | yes | rc 1, 1 of 1 failed |
| C35 | (a) any iterable accepted as demotedBefore | yes | rc 1, 1 of 1 failed |
| C35 | (b) the last figure taken as is (null) | yes | rc 1, 1 of 1 failed |
| C35 | (c) the gate timer given the absolute deadlineMs (no `- now()` and no clamp), so setTimeout fires at once | yes | rc 1, 1 of 1 failed |
| C35 | (c) no far-deadline refusal | yes | rc 1, 1 of 1 failed |
| C35 | (d) an in-place freeze of the rows' names | yes | rc 1, 1 of 1 failed |
| C35 | (d) the kept remaining passed to the hook | yes | rc 1, 1 of 1 failed |
| C35 | (d) demoted row is the walk's row | NO on C35 (d); yes after C11 asserted the walk kind's row | see the rows below |
| C35 | (d) rowOf with slice() kept | yes | rc 1, 1 of 1 failed |
| C35 | (e) grantedPeriod only on the first grant's stop | yes | rc 1, 1 of 1 failed |
| C35 | (f) no name check in the item's seal | yes | rc 1, 1 of 1 failed |
| C36 | (a) pendingDemoted omitted | yes | rc 1, 1 of 1 failed |
| C36 | (a) an empty final storeBatch sent | yes | rc 1, 1 of 1 failed |
| C36 | (b) a missing proved entry stored as undefined | yes | rc 1, 1 of 1 failed |
| C36 | (c) skippedExtra omitted | yes | rc 1, 1 of 1 failed |
| C36 | (c) keyLen from the wrong source | yes | rc 1, 1 of 1 failed |
| C36 | (c) maxFile from the wrong source | yes | rc 1, 1 of 1 failed |
| C36 | (c) the listing's file object passed | yes | rc 1, 1 of 1 failed |
| C36 | (c) a file copy keeping rootReal | yes | rc 1, 1 of 1 failed |
| C36 | (c) listed.skipped passed as is | yes | rc 1, 1 of 1 failed |
| C36 | (c) the rules hash in pool mode only | yes | rc 1, 1 of 1 failed |
| C37 | roomLeft: the spent-since term dropped | yes | rc 1, 1 of 1 failed |
| C37 | roomLeft: A ignored | yes | rc 1, 1 of 1 failed |
| C37 | roomLeft: > for >= | yes | rc 1, 1 of 1 failed |
| C37 | roomLeft: the max floor dropped | yes | rc 1, 1 of 1 failed |
| C37 | roomLeft: the worst-case term dropped | yes | rc 1, 1 of 1 failed |
| C37 | roomLeft: null read as no limit | yes | rc 1, 1 of 1 failed |
| C37 | batchFits: n not subtracted | yes | rc 1, 1 of 1 failed |
| C37 | batchFits: n subtracted from bytes | yes | rc 1, 1 of 1 failed |
| C37 | batchFits: null read as no limit | yes | rc 1, 1 of 1 failed |
| C37 | c2c: a partial figure adopted | yes | rc 1, 1 of 1 failed |
| C33 | the pool answer carrying measuredStop at the top | yes | rc 1, 1 of 1 failed |
| C33 | newPeriod and grantedPeriod top-level on a pool newPeriod | yes | rc 1, 1 of 1 failed |

## Reruns and added mutants

| check | mutant | red seen | run |
|---|---|---|---|
| C14 | lowLeft alone after a re-gate (round-3 form) | yes | rc 1, 1 of 1 failed |
| C17 | endOf without moved (run on C10, the real pass) | yes | rc 1, 1 of 1 failed |
| C17 | endOf without moved (run on C32, the in-walk extend) | yes | rc 1, 1 of 1 failed |
| C11 | no reported Set AND no demotedHere (the two guards together) | yes | rc 1, 1 of 1 failed |
| C11 | no demotedHere alone (reported still guards) | NO | rc 0, 0 of 1 failed |
| C35 | (d) demoted row is the walk's row (run on C11, the names kind) | yes | rc 1, 1 of 1 failed |
| C35 | (d) the pass kind's row is the walk's row | yes | rc 1, 1 of 1 failed |
| C8 | charge after sending (after the threw arm) | yes | rc 1, 1 of 1 failed |

## Review round 1 (01-01)

Run the same way, with --test-timeout=60000. The first two C31 rows above were anchored on the old demotedList; the
Set-form rows below replace them. The C32 bare-await row replaces the red-by-timeout run.

| check | mutant | red seen | run |
|---|---|---|---|
| C26 | pool gate view drops the listing's skips (weekly compare) | yes | rc 1, 1 of 1 failed |
| C29 D16 partial | D16 stop skips demoting the denied names | yes | rc 1, 1 of 1 failed |
| C29 D16 partial | D16 stop: a failed demote ends budget, not weekly | yes | rc 1, 1 of 1 failed |
| C4 listing | listing refusal without pre() (pool end precheck lost) | yes | rc 1, 1 of 1 failed |
| C31 | storeBatch returning no demoted (Set form) | yes | rc 1, 1 of 1 failed |
| C31 | demotedBefore not subtracted (Set form) | yes | rc 1, 1 of 1 failed |
| C32 | the re-gate awaited bare (hook now rejects after 3 s) | yes | rc 1, 1 of 1 failed |

## Review round 2 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C37 W1 | a full remaining with a null chargeAtRemaining adopted at the run's charge | yes | rc 1, 1 of 1 failed |
| C20 items | no item limit (bytes only) | yes | rc 1, 1 of 1 failed |
| C20 items | POOL_BATCH_ITEMS 20000 | yes | rc 1, 1 of 1 failed |
| C20 keys | a present entry with any key accepted | yes | rc 1, 1 of 1 failed |
| C12 N5 | the re-gate answer validated on the original, then copied (two reads) | yes | rc 1, 1 of 1 failed |
| C6 N5 | the gate remaining read again from the original | yes | rc 1, 1 of 1 failed |
| C12 N9 | the re-gate counts not validated (poolPair dropped on worstCase) | yes | rc 1, 1 of 1 failed |

## Review round 3 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C12 N5 r3 | the re-gate answer copied with its remaining (read) | yes | rc 1, 1 of 1 failed |

## Review round 4 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C1 N9 | the pin read again from input.pool | yes | rc 1, 1 of 1 failed |
| C20 keys | a present entry with any key accepted (re-run on the because assertion) | yes | rc 1, 1 of 1 failed |
| C35 (c) N6 | past set before the 15-minute refusal | yes | rc 1, 1 of 1 failed |
| C35 (c) N6 | past set before the usable-clock refusal | yes | rc 1, 1 of 1 failed |
| C37 W3 | a partial pass figure not refused | yes | rc 1, 1 of 1 failed |
| C37 W3 | a partial storeBatch figure not refused | yes | rc 1, 1 of 1 failed |

## Review round 5 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C17 W1 | the tEnd period check moved above the nothing check | yes | rc 1, 1 of 2 failed |

## Review round 6 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C37 W1 r6 | a full remaining with no chargeAtRemaining passes the ok-answer check | yes | rc 1, 1 of 1 failed |
| C20 keys r6 | any non-empty string key accepted | yes | rc 1, 1 of 1 failed |
| C20 keys r6 | the lock's integer check dropped | yes | rc 1, 1 of 1 failed |
| C20 keys r6 | the lock floor check dropped | yes | rc 1, 1 of 1 failed |
| C1 N3 r6 | input.pool read outside a try | yes | rc 1, 1 of 1 failed |
| C1 N7 r6 | bucketPrefix set before the 15-minute refusal | yes | rc 1, 1 of 1 failed |
| C1 N5 r6 | the re-gate function not checked (no gate, no pass, no batch) | yes | rc 1, 1 of 1 failed |
| C3 N5 r6 | a failing storeBatch answer's own end dropped (always weekly) | yes | rc 1, 1 of 1 failed |
| C35 N4 r6 | the re-gate view's remaining not frozen (the write returns a valid go) | yes | rc 1, 1 of 1 failed |

## Review round 7 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C32 W1 r7 | the gate awaited bare (no race); the gate rejects 3 s after the call | yes | rc 1, 1 of 1 failed |
| C29 W2 r7 | weeklyCost not given to the pass (P1 stand-in ctx) | yes | rc 1, 1 of 1 failed |
| C8 W2 r7 | weeklyCost not given to the pass (D16 through takeSnapshot) | yes | rc 1, 1 of 1 failed |
| C5 N3 r7 | the pass sends nothing (the order check was vacuous without its premises) | yes | rc 1, 1 of 1 failed |
| C17 N4 r7 | only the named flags move under pool (on the endings alone) | NO | rc 0, 0 of 1 failed |
| C17 N4 r7 | only the named flags move under pool (after the poolAnswer arm) | yes | rc 1, 1 of 1 failed |

## Review round 8 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C32 W1a r8 | no timer on the re-gate (awaited bare) | yes | rc 1, 1 of 1 failed |
| C32 W1b r8 | the re-gate timer ignores deps.poolHookMs (POOL_HOOK_MS, 2 min) | yes | rc 1, 1 of 1 failed |
| C1 N2 r8 | Array.isArray back outside pinOf's try | yes | rc 1, 1 of 1 failed |
| C17 N3 r8 | a top-level key overwrites the ending's own pool key | yes | rc 1, 1 of 1 failed |
| C37 N4 r8 | a chargeAtRemaining past run.charge is adopted | yes | rc 1, 1 of 1 failed |
| C35 N5 r8 | the 15-minute refusal before usable(t) | yes | rc 1, 1 of 1 failed |
| C20 N6 r8 | no ceiling on a stored lock | yes | rc 1, 1 of 1 failed |
| C33 N7 r8 | backuprun never retries a newPeriod in the granted week | yes | rc 1, 1 of 1 failed |

## Review round 9 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C10 W1a r9 | the pass and storeBatch are given bucket: null | yes | rc 1, 1 of 1 failed |
| C10 W1b r9 | the pass alone is given bucket: null | yes | rc 1, 1 of 1 failed |
| C10 W1c r9 | storeBatch alone is given bucket: null | yes | rc 1, 1 of 1 failed |
| C32 W2 r9 | the gate awaited bare (no race); gate rejects 8 s after the call | yes | rc 1, 1 of 1 failed |
| C32 W3a r9 | no timer on the re-gate (awaited bare) | yes | rc 1, 1 of 1 failed |
| C32 W3b r9 | the re-gate timer ignores deps.poolHookMs (POOL_HOOK_MS, 2 min) | yes | rc 1, 1 of 1 failed |
| C36 N5 r9 | the gate view's skippedExtra is always 0 | yes | rc 1, 1 of 1 failed |

## Review round 10 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C37 W1 r10 | the bytes half of the charge check deleted | yes | rc 1, 1 of 1 failed |
| C1 N2 r10 | an array bucket passed through uncopied | yes | rc 1, 1 of 1 failed |
| C20 N3 r10 | storeBatch naming another bucket is not a move | yes | rc 1, 1 of 1 failed |
| C1 N6 r10 | the table checks outside a try | yes | rc 1, 1 of 1 failed |

## Review round 11 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C20 W1 r11 | the lock ceiling read from t, the run's start | yes | rc 1, 1 of 1 failed |
| C17 W1b r11 | no usable() check on the lock ceiling's reading | yes | rc 1, 1 of 1 failed |
| C35 N2 r11 | the re-gate's default time limit 1 ms | yes | rc 1, 1 of 1 failed |
| C35 N3a r11 | the re-gate view not frozen at the top | yes | rc 1, 1 of 1 failed |
| C35 N3b r11 | the gate view not frozen at the top | yes | rc 1, 1 of 1 failed |
| C17 N6 r11 | the tEnd period check moved above the nothing check (rerun after the five-readings premise was dropped) | yes | rc 1, 1 of 2 failed |

## Review round 12 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C35 W1a r12 | no below-t refusal at the gate | yes | rc 1, 1 of 1 failed |
| C35 W1b r12 | no cap at the deadline's distance from t | NO | rc 0, 0 of 1 failed |
| C35 W1c r12 | no cap and no below-t refusal | yes | red by timeout (no answer in 150 s, killed) |
| C29 N2 r12 | an ok pass answer under another bucket is not a move | yes | rc 1, 1 of 1 failed |
| C29 N3a r12 | the pass's end passed through unchecked | yes | rc 1, 1 of 1 failed |
| C29 N3b r12 | storeBatch's end passed through unchecked | yes | rc 1, 1 of 1 failed |
| C20 N5 r12 | the proved entry kept as given, not copied | yes | rc 1, 1 of 1 failed |
| C17 N4a r12 | the nothing check reads an empty objects map in pool mode | yes | rc 1, 20 of 27 failed |
| C20 N4b r12 | a stored name not skipped when seen again | yes | rc 1, 1 of 27 failed |

C35 W1b is EQUIVALENT while the below-t refusal holds: a gate-time reading at or past t cannot leave more than deadlineMs - t, so the cap only binds when the refusal is gone (W1c, red by timeout). W1c left its test child running after the 150 s kill; it was stopped by its pid.

## Review round 13 (01-01)

| check | mutant | red seen | run |
|---|---|---|---|
| C29 N1a r13 | stop fields read the raw answer (the old poolStopFields) | yes | rc 1, 1 of 1 failed |
| C29 N1b r13 | only the new-period half reads the raw end | NO | rc 0, 0 of 1 failed |
| C29 N2 r13 | the pass's refund below the figure's adoption | yes | rc 1, 1 of 1 failed |
| C35 N3 r13 | no check of the prediction's clock reading | yes | rc 1, 1 of 1 failed |
| C35 W1a r13 | no below-t refusal at the gate (rerun: the arm now steps back at the gate reading only) | yes | rc 1, 1 of 1 failed |

C29 N1b is EQUIVALENT: newPeriod is on POOL_WALK_ENDS, so a raw end of newPeriod always maps to newPeriod; only the moved half could carry a callee field past an unlisted end, and N1a shows that half.
