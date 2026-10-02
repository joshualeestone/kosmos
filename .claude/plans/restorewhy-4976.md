# restorewhy-4976: a refused Restore says why (kosmos#4976)

Written 2026-10-01 23:44 CDT. Base origin/main a7cae2b3e. Filed by me from #4896's round 9 review.

## Cause
The Removed list's Restore handler (web/index.html, the '#removed-list' click listener) answers EVERY failure with
"Restore failed. Try again." and drops the engine's reason (POST /api/agent/:name/restore answers a refusal 400 with
{ outcome: 'refused', because }). Most refusals are not cleared by a retry: the account folder is gone (#2609), the
removed list is unreadable, and from #4896 another agent now holds the folder.

## Change
- A REFUSED restore with a reason: the row reads "Not restored" and the reason goes to #removed-msg (role=alert, the
  region the blocked-row explanation already uses), first letter raised (several engine sentences start lowercase).
  An in-flight "Starting X again" stays beside it, as the blocked-row handler keeps it.
- Any other failure (no body, a 500, a dropped answer): "Restore failed. Try again." as before. True for those.
- The network-failure catch and the projects list's Restore (which already shows its error) are unchanged.

## Decided, rejected
- Rejected: putting the reason on the button. Sentences like the #4896 one are two sentences long; the message
  region is where this list already explains a refusal.
- Weakest premise: that every engine refusal sentence reads right as a standalone line with its first letter raised.
  The current set (remove.restoreInner) all do; a new lowercase-then-name sentence would read oddly, not wrongly.

## Validation
- docs/browser-checks/render-restore-refused-4976.js (new): the refused arm (button + exact message) and a CONTROL
  (a reason-less 500 keeps "Restore failed. Try again." and writes no reason). Queued on Agent1s.
- browser-checks-reason-grep.test.js counts updated deliberately (+2 finding sites, +1 launch catch), measured.
- Page script compile-checked.
