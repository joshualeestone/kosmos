# consolidated-9574: three CSS scans anchored at a brace (kosmos#9574)

**Measured (alone on the mini).** web.consolidated-980.test.js took 65 s for 13 tests whose own work is milliseconds.
Two regexes over the 7 MB page began with `[^{}]*` and no anchor, so the engine retried them from every position:
the .lstate scan 32.7 s (in its test), the scroll-path scan 32.1 s (at load). web.role-picker.test.js had the same
shape over the 1.2 MB stylesheet, 6.3 s. After: the two files run 17 tests in 122 ms.

**The change.** The .lstate and #import-text scans start with `(?<=^|[{}])`. That is exact for them: each match ends
on a `}` or a `{`, so the next search starts after a brace, and from there `[^{}]*` already runs back to the nearest
one. The scroll scan is different: its match ends inside the block, so the next search starts mid-block, and a
lookbehind would drop a nested rule (review round 1 found it, with a failing input). It is replaced by
selectorsBeforeScrollRules(), the same scan in linear time: each match starts at the later of where the last one ended
and just after the nearest brace before the literal, which is where the greedy regex started. Measured, not only
argued: against the old regex on 200,000 generated inputs (126,238 with a match, the reviewer's nested case among them),
0 differences; the reviewer's fuzz of the two lookbehind scans found 0 differences. On the real page each new scan
returns the old matches, index and capture (7, 2 and 5).

**Still able to fail.** On copies of the page: a `.lrow > .lstate { display: none }` rule turns the EYE-only test red;
the two sub-view scroll rules changed to `overflow-y: visible` turn the scroll test red; a planted
`.rolepick #import-text` rule turns the import test red. Unmodified copies pass (role-picker's copy has one unrelated
red, present in both arms: a file the copy lacks).

**Rejected.** Rewriting the scans as a CSS parser (more change, same answers). web.layout-picker and
web.ring-weight-8628 have the same shape but run in 0.2 s and 0.1 s, so they are left.

**Weakest premise.** That the hosted 298 s was the same regex cost. The mini shows 65 s to 0.1 s; hosted is slower per
core, which fits, but it is not measured there.
