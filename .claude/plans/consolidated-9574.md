# consolidated-9574: three CSS scans anchored at a brace (kosmos#9574)

**Measured (alone on the mini).** web.consolidated-980.test.js took 65 s for 13 tests whose own work is milliseconds.
Two regexes over the 7 MB page began with `[^{}]*` and no anchor, so the engine retried them from every position:
the .lstate scan 32.7 s (in its test), the scroll-path scan 32.1 s (at load). web.role-picker.test.js had the same
shape over the 1.2 MB stylesheet, 6.3 s. After: the two files run 17 tests in 122 ms.

**The change.** Each scan starts with `(?<=^|[{}])`, so a match may start only at the start or right after a brace.
That is where these matches started anyway: `[^{}]*` extends left to the nearest brace, and each match's end (a `}`, a
`{`, or for the scroll scan text that cannot reach the next rule without crossing a brace) leaves the next search at a
boundary. Measured, not only argued: on the real page each new scan returns the same matches, index and capture, as
the old (7, 2 and 5).

**Still able to fail.** On copies of the page: a `.lrow > .lstate { display: none }` rule turns the EYE-only test red;
the two sub-view scroll rules changed to `overflow-y: visible` turn the scroll test red; a planted
`.rolepick #import-text` rule turns the import test red. Unmodified copies pass (role-picker's copy has one unrelated
red, present in both arms: a file the copy lacks).

**Rejected.** Rewriting the scans as a CSS parser (more change, same answers). web.layout-picker and
web.ring-weight-8628 have the same shape but run in 0.2 s and 0.1 s, so they are left.

**Weakest premise.** That the hosted 298 s was the same regex cost. The mini shows 65 s to 0.1 s; hosted is slower per
core, which fits, but it is not measured there.
