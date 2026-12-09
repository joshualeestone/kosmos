# stepupwin-9852: the step-up trust test's file-mode assert skips Windows

**Card:** kosmos#9852 (closed; its test reds the nightly Windows run of the unselected tests).

**Seen:** run 48278539799 (kosmos#9689, windows rest 2), `server.stepuptrust-9852.test.js:65`:
`assert.equal(fs.statSync(file).mode & 0o777, 0o600)` gave 438 (0o666) against 384 (0o600), on both tries.
Windows has no POSIX file modes; the 0o600 the code asks for cannot show there.

**Change:** that one assert runs only off Windows, in the form the repo already uses for the same assert
(`if (process.platform !== 'win32') assert.equal(... & 0o777, 0o600)`, e.g. engine/accounts.fsync-5434.test.js:63,
engine/cert-watch.test.js:131). Nothing else changes; the cookie-not-on-disk assert beside it still runs everywhere.

**Proof the assert still runs on the Mac:** with the expectation mutated to 0o644 (unguarded) the file goes red here;
restored, 12 of 12 pass.

**Not in scope:** other tests' mode asserts. That run's ten windows-rest jobs marked exactly three files RED
(`server.stepuptrust-9852.test.js`, `engine/backupboard-10517.test.js`, `engine/tmuxquiet-10529.test.js`, read from the
`RED ` lines of jobs windows rest 2, 4 and 5); the other two are Mona Lisa's, on branch winrestore-9689. Tests the
windows-rest selection does not run are not covered by that statement.
