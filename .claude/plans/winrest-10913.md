# winrest-10913: the nightly Windows rest run green again (kosmos#10913)

Finished means: engine/create.testboard-refusal-10803.test.js and engine/restoredagents-10783.test.js pass on hosted Windows, with no protection of the real home weakened in production.

1. engine/testboardhome.js: the always-on protection of this computer's own home judges the real temp folder against that home only, so a test's stand-in home made inside temp no longer takes temp's exemption away (on Windows temp is inside the home). A test fakes the Windows layout; it fails on main.
2. engine/restoredagents-10783.test.js: a stand-in Task Scheduler (a test process is refused the real one, so "known" could only say "unsure"), and the whole-path @-import arm on Windows asks for the general warning (a backslash makes the imports unreadable, by design).
