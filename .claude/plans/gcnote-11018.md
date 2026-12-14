# gcnote-11018: runner-gc reports objects that left the disk instead of failing

Refs #11018. Branch gcnote-11018.

## What happened

Run 49189170771 compacted kosmos-ci-agent1s (13069 MB of .git/objects, 17 GB free before). The gc and the fsck
finished, then the guard after them failed the job: reachable objects not on disk went from 9342 to 9849. So 507 objects
the partial clone had fetched were dropped by `gc --prune=now`; each is fetched again from GitHub when a job needs it.
The job stopped before printing the size after, so the saving was never read, and the second runner
(kosmos-ci-agent1s-2) was held back waiting on this call.

## The call

The guard runs after the gc and the fsck, so failing there protects nothing: the objects are already gone. It now:

- prints the size after and the MB freed first;
- then prints the before and after counts;
- reports a rise as a `::notice::` with the number, and the job passes.

The checks that DO protect something, before any change (no local-only branch commits, no stash, no lock, one worktree,
the right origin), and the fsck after the gc, are unchanged.

## Rejected

- Keep failing, and dispatch the second runner anyway: the second run would end red the same way, and red runs on a
  by-hand maintenance job teach people to ignore it.
- Stop gc from pruning promisor objects (no `--prune=now`): that is where the saving comes from; 507 refetchable objects
  against about 13 GB of duplicates is the right trade.

## Weakest premise

That a job fetching those objects again costs little. They were fetched once already for some job, and a partial clone
fetches lazily in small batches; if a later run on that runner shows a slow first fetch, that changes the call.
Also that GitHub still serves them: the count covers only objects reachable from this checkout's refs, which match what
the remote advertised at its last fetch, so a ref GitHub has since dropped (a closed pull request's merge ref) could
name an object it no longer serves. A job that needs that ref fetches it again anyway.

## Review 1 (sonnet)

The count after the gc now fails with an error line if git cannot count (it ran bare under -e before). The availability
premise above was added. NITs left: the notice line's length; the stub depends on the call order (a change fails loudly).

## Review 2 (opus)

- Commits are no longer covered by the notice: a separate count over commits only (`rev-list --all --missing=print`
  without --objects; checked on git 2.53 to count a deleted commit) still fails the job if it rises, so the header's
  "every ref and its history stays" stays true for test.yml (#1794). Blobs and trees get the notice.
- The notice no longer states as fact that every object comes back: "while GitHub still serves it".
- No upper bound on the blob count: a blob a job needs is fetched on demand, and the count is printed for the card;
  a bound would only turn a finished gc red again. That is the call; a run that later shows slow fetches changes it.
- The rise arm also checks the size-after line comes before the notice.

## Review 3 (sonnet)

- The header now says "more reachable commits missing than before", which is what the check compares.
- The counts are a signal, not an inventory: rev-list cannot walk into a tree that is not on disk, so if the gc drops a
  tree whose blobs were already missing, the total can stay flat. The notice no longer says "(no commits)"; the commit
  count is the check that fails. A flat count does not prove nothing left the disk.

## Review 4 (opus)

- The header's "what it discards" now names the reachable blobs or trees a gc can drop, with the run's 507.
- A test arm runs the workflow's real mcommits() line on a repo with a reachable commit deleted: 0, then 1.
- Not done: telling a tree from a blob in the notice. rev-list --missing=print cannot type a missing object, and a
  missing tree only slows a history read by a lazy fetch; that cost is the weakest premise above.

## Review 5 (sonnet)

- The comment at the notice no longer argues that failing there protected nothing (the same is true of the kept commit
  check, whose point is the signal); the reason is here. Why commits still fail: a missing commit breaks the history
  test.yml reads (#1794), which a red run should say; a missing blob or tree is fetched again on demand.
- The counts before any change now fail with an error line too.
- Not done: a step summary for the count. The notice carries the number, and after merge it is recorded on #11018.

## Review 6 (opus)

- Why the gc dropped reachable objects is NOT confirmed. One guess: objects in non-promisor packs under a tree missing
  from disk, which the repack walk cannot reach. If so the loss can repeat and grow, so the notice count is recorded on
  #11018 after EVERY dispatch, not only the next one; a count that grows run on run changes this call.
- The before-gc error lines name which count failed; the main arm pins the commit count (0 before, 0 after).

## Tests

`tools/test-ci-runner-gc-11018.sh`: a new arm stands in a `missing()` that counts 3 before and 10 after. The job passes,
prints the size after, and gives the notice with 7. The main arm now also asserts no notice when nothing left. A mutant
with the old workflow fails the new arm.

## After merge

Dispatch runner-gc on kosmos-ci-agent1s-2 and record its before and after, and the notice count, on #11018. Every
later dispatch records the notice count too.
