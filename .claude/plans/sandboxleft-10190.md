# sandboxleft-10190: the person's uninstall removes test agents left in KosmosSandbox\

Card: kosmos#10190 (follow-up to #10188, PR #10192). Stacked on branch sandboxfolder-10188.

## Finished looks like
After the person removes Kosmos from a Windows PC, no test agent's task that a crashed throwaway (test) board left
in Task Scheduler's KosmosSandbox\ folder, and that was there when the removal began, is still there to start at
sign-in; the removal's report names each one it removed or could not remove.

## Decision
- Uninstall's first whole-list read (win32job.kosmosFolderTasks) also returns `sandboxPaths`, the tasks in
  KosmosSandbox\. No second query, so no existing call sequence changes.
- win32uninstall.removeSandboxLeftovers ends and deletes each by its exact path (win32job.removeSandboxTask), and
  reports each in `done`, or in a note with the Task Scheduler steps when Windows keeps one (review 4).
- These are not the person's agents and need none of the person's folders, so a failure here keeps nothing back
  (folders still go) and an unreadable list is a note.
- removeSandboxTask refuses any path outside KosmosSandbox\ (and any with a quote), and refuses in a sandboxed
  process (guardBoot non-null), where it would reach another live test's agents.

## Rejected
- The test harness cleans up after itself: the leftover exists precisely because the test crashed before it could.
- A notice on the person's board when KosmosSandbox\ holds tasks: adds UI for a test-only artifact, and the person
  would still have to act by hand.
- Removing them on every board start: a live test on the same machine would lose its agents mid-run.

## Weakest premise
That nothing a person relies on lives in KosmosSandbox\. Only #10188 writes there, and only for a board whose data
root names its own anchor, so a person's own agents never do.

## Accepted limits
- A test running at the moment the person uninstalls loses its agents' tasks.
- A sandbox task registered between uninstall's first read and its removal step is not removed.
- Leftovers from builds before #10188 are in Kosmos\ and go with the person's agents as before.
- Not run on Windows here; the full-uninstall arm runs in the Windows CI suite (skipped on the Mac).

## Tests
- engine/win32uninstall.sandboxleft-10190.test.js: the split read (with lookalike folders), exact-path removal,
  already-gone, a failure's first line (CRLF), refusal of other folders and of a quote, a sandboxed process refused
  with a product control, uninstall's report of removed and kept leftovers, the unreadable note, and a sandboxed
  uninstall touching nothing.
- engine/win32uninstall.test.js: a full uninstall with a leftover (Windows only), and the pinned read shape.

## Review notes
- Review 1: removal is confirmed by the read uninstall already makes after the person's tasks go (the same rule as
  theirs), not by what /Delete printed, so a non-English Windows reads "already gone" correctly. Any sandboxed
  process, the fail-closed HOME-only one included, touches no leftover and reports nothing (it would otherwise have
  told the person to delete that sandbox's own live agents). A failed first read adds no second note. Accepted: the
  empty KosmosSandbox folder itself stays in Task Scheduler; it holds nothing and starts nothing.
- Review 2: removeSandboxTask accepts only KosmosSandbox\agent-<leaf>, a leaf with no backslash, slash, quote or
  '..'. A full-uninstall arm (Windows) pins a kept leftover (as revised in review 4: a note, the removal
  finishes and the folders go).
- Review 3: only tasks of the test-agent shape are tried; anything else in KosmosSandbox\ is named in a note and
  left, so it cannot keep every removal unfinished. The test leftovers are reported after the person's own tasks.
  Accepted: a sandbox task registered during the removal is not checked by the settle re-read (stated above); a
  machine with many leftovers gets one line each (they are rare, and each line is something the person can verify).
- Review 4: a leftover Windows keeps is a note, not `left`: a test artifact does not keep the person's removal
  unfinished (and the Start menu entry for removing Kosmos again). Weakest point: that kept task still starts at
  sign-in until the person deletes it by the note's steps.
- Review 5: comments say the removal reaches test-agent tasks only; reportSandboxLeftovers no longer takes `left`
  (it never writes it). The full-uninstall arms run on Windows CI (tools/windows-rest.js runs every engine test the
  windows.yml shards do not), not on the Mac.
