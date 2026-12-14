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

## Tests

`tools/test-ci-runner-gc-11018.sh`: a new arm stands in a `missing()` that counts 3 before and 10 after. The job passes,
prints the size after, and gives the notice with 7. The main arm now also asserts no notice when nothing left. A mutant
with the old workflow fails the new arm.

## After merge

Dispatch runner-gc on kosmos-ci-agent1s-2 and record its before and after on #11018.
