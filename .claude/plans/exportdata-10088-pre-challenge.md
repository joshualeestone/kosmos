---
pre_challenge: true
method: challenge-loop
branch: exportdata-10088
diff_hash: baeb5b9b4158ca7b15ebcda58e69fa14719f864ff628f476db616f446d645b51
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T22:07:22Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's 8-round review cap (Splinter's usage rule of 2026-10-22: past 8 rounds only for a BLOCKER). Round 8 found no BLOCKER; every finding of every round is fixed, and anything later goes to a follow-up card.
**Fixed:** every finding from rounds 1 to 8 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

Rounds 1 to 5 (fixes in dd564da6d6, 7d1b34f765, e6b548cd91, cf8b212d52, 3a86925369, 146e9bf627, 223879615d, 83fe998310, 9fa9423c29):
- the reader needed listRoots' records; the summary grouped files by first path segment, now by the longest root name
- the agent bar was a presented-token check, now isViaScreen
- a timer-stop test that could not fail; a walk-count test that depended on timing
- the entry limit did not count LEFT-OUT.txt; one file over MAX_FILE blocked the whole export
- off-thread scan: a stale worker's exit ended the next one (identity guard); a silent worker hung the download (deadline);
  "online" fired before the scanner loaded (a ready message)
- remote step-up added for GET and HEAD; the step-up test sent POST for every route

#### Iteration 6
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [BLOCKER] server.js remoteStepUpRefusal: a remote sign-in of any age took the export (OUTLIVES bounds only a typed code) --> FIXED (d7a80dd2b7, REMOTE_RECENT_READS, twelve minutes)
- [WARNING] server.js: nothing tested one download at a time or the place given back --> FIXED (d7a80dd2b7)
- [NIT] dataexport-scan-worker.js:3 comment said the opposite of the code --> FIXED (d7a80dd2b7)
- [NIT] a refusal at the gate is JSON, not refuseDownload's 204 --> stated in the plan
- [NIT] each click walks again --> measured, stated in the plan

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] server.js: the head waited for the first stored file --> FIXED (a2be568bcd, 09e1084482, b79a1d24d6; the fix's own route test then found writeHead sends nothing without flushHeaders)
- [NIT] a never-ready worker was forced online --> FIXED (a2be568bcd)
- [NIT] board-thread cost of a 64 MB file unmeasured --> measured, in the plan
- [NIT] the step-up test called the function only --> FIXED (a request through the board reaches the gate)
- [NIT] two sentences not told apart in the worker tests --> FIXED (a2be568bcd)

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] engine/dataexport.js tooLargeFor: listed sizes passed while headers took the stream past the same bound, cutting a 3.5 GB download --> FIXED (96c74a9332)
- [WARNING] engine/dataexport.js collect: the roots skipped backupsnapshot.rootsOf --> FIXED (96c74a9332)
- [CONVENTION] no test for a worker's ok:false answer --> FIXED (96c74a9332)
- [NIT] the MAX_TEXT size typed by hand --> FIXED; [NIT] a 429 paid for the folder reads --> FIXED; [NIT] the plan's counts --> FIXED (all 96c74a9332)

### Evidence
- engine/dataexport-10088.test.js 23, server.export-10088.test.js 10, server.stepuphere-8728.test.js and server.remotestepup-6595.test.js: 77 of 77 at 96c74a9332.
- Mutants, each failing a named test: rounds 6 to 8 (the time bound, the 429, the place's reset, started, the flush, the forced-online timeout, the header count, rootsOf, ok:false scanned here, the stream bound).

### NITs (non-blocking, across all iterations)
- none outstanding

### Strengths (across all iterations)
- The export composes the backup's own lister, reader and scanner, so its per-file rules cannot drift from a backup's.

## Addendum 2026-12-05 16:51 CST
After the proof: two repo guards found on Windows shard 3 (engine.reachable NO_LITERAL_EXPORTS gains the scanner worker; the engine test requires tmpscope first, #9104). Test-only and guard-list lines; no product code changed. converged stays false (8-round cap).
