# agysigninwin-9689: engine/agysignin.test.js on Windows (kosmos#9689)

**Finished looks like:** the nightly Windows run's two reds in engine/agysignin.test.js ("#3998 W1/W2 (#4960)" and
"#3998 round 20") pass on Windows, and both tests still fail on a Mac if anything other than the start's own
clean-up kills the sign-in session.

**Cause (Mona Lisa, windows rest 5, run 47752166870):** both tests count `kill-session` calls on the test's fake
tmux and expect exactly 1, the kill made by `start()`'s own clean-up (`tmuxsignin.endSession(..., { replacing: true })`).
`tmuxsignin.endSession` returns before its kill on win32 (the terminal sign-ins do not run there), so Windows counts 0.

**Change:** one constant `START_KILLS` (1, or 0 on win32) and both assertions expect it. Test only; no product code.

**Rejected:** skipping the two tests on Windows (they still check the terms keys and Show on Windows); changing
endSession to kill on Windows (the sign-ins do not run there).

**Weakest premise:** that endSession's early return is the only Windows difference on these paths. Not measured on
Windows; the next nightly Windows run is the measurement. On Windows both tests stopped at the kill count, so every
assertion after it (Show and its { ok: true } in W1/W2, the CONTROL checks in round 20) has never run there.

**Known limit:** on Windows the kill-count assertion cannot fail, because no kill happens on these paths there; it
guards an extra kill only on a Mac and Linux.
