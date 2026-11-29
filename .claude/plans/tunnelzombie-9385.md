# tunnelzombie-9385: a zombie or a once-unreadable command line does not hold the tunnel gate

Card: kosmos#9385. tools/test-tunnel-handshake-gate.sh "an earlier gate's connector under another temp root does not
hold -> PASS" went red once (exit 2, "still running (pid 78210)") in a full validation on Agent1s under two concurrent
suites, on a branch that touches no tools/ file. Passed 66/66 alone.

## What was measured
- On this Mac, a ZOMBIE (killed, not reaped): `kill -0` succeeds, `ps -o command=` prints `<defunct>`, `ps -o stat=`
  prints `Z`, and `pgrep -f` no longer matches it.
- The gate's second scan counts a live pid whose command line has no readable --state-dir as "could be ours".
- The stubs this test starts exec as `kosmos-gate-stub-*`, which the gate's `kosmos-tunnel run` patterns cannot match,
  and the gate waits for its own connector: so the held pid was a stand-in (this run's or another run's), not a stub.

## Cause (reasoned, not reproduced)
Another concurrent run's stand-in, matched by this gate's pgrep, was killed before this gate's ps read it: a zombie,
read as an unreadable connector, counted. A transient failed argument read under load would do the same.

## Change
- tools/tunnel-handshake-gate.sh: `_gate_gone` (not alive, or stat Z) in both scans; a command line with no state dir
  is read again up to three times (0.1 s apart) before it counts; the refusal names each pid's reason.
- tools/test-tunnel-handshake-gate.sh: eight rows (see the review rounds below for the last three); row count 66 -> 74.

## Rejected
- Changing only the test (the card's suggestion, matching only its own temp roots): the gate's own scan is what
  counts the foreign pid, and a production gate meets the same race when a connector is being stopped.
- Treating any unreadable pid as gone: unsafe; a live connector we cannot read could be ours (control row).

## Weakest premise
That pid 78210 was a zombie or a failed read. The log has only the pid. The new reason text makes the next red say.

## Mutants (each red)
main's gate (4 red), no zombie skip (1), no re-read (1), never count unreadable (3).

## Review round 1 (opus)
- WARNING: the zombie stand-in (sleep 30) could exit before its two rows end on a loaded machine. Now sleep 300,
  killed explicitly, cleared after, and killed by the EXIT trap if the run stops early.
- NITs taken: the scan's block comment names _gate_gone and the re-read; the stub's scan-telling comment; a row label
  that claimed more than it measured.

## Review round 2 (sonnet)
- WARNING: the first scan's zombie skip had no row (a revert to bare kill -0 stayed green). Added a pair: a zombie on
  this gate's own state dir -> PASS, a live one -> CANNOT TELL "(its state dir is this gate's)". Mutant now red (1).
  Row count 71 -> 73.
- `sleep 0.1` falls back to `sleep 1` where fractions are refused (busybox), quietly.
- Row label says "ps reports as a zombie": the row simulates one with a stubbed ps; the zombie behaviour itself was
  measured with a real zombie on this Mac (python fork, kill, no wait).
- Deferred: "pid" before a list of pids (cosmetic; the matched text is unchanged); the once-asked check is weak under
  concurrency but cannot make the PASS row pass without a real re-read.

## Review round 3 (opus)
- WARNING: the card's own race (alive at the first look, a zombie by the read) had no row. Added: stat S once, then
  Z, command line <defunct> -> PASS. It guards the post-loop `[ -z "$d" ] && _gate_gone && continue` (deleting it
  counts the pid). The in-loop `_gate_gone && break` only ends the re-reads early; deleting it costs 0.2 s, not
  correctness, so no row pins it.
- NITs: comments name EPERM (another user's pid reads gone, as before) and Linux procps Zl; plan summary updated.

## After convergence: the full validation's shell shard 1 (09:42)
- tools/test-sleep-control-guard-6710.sh refused `sleep 300 & ZPID=$!`: a stray `pkill -f sleep` from another suite
  would end that control mid-row, the same class of race as this card. Now `perl -e 'select(undef, undef, undef, 300)'`
  (the repo's form). Guard passes, gate test 74/74. Re-reviewed (round 5) before re-queueing.
