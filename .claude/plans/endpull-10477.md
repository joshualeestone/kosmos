# endpull-10477: the long-chat pull test stops racing its own dots window (kosmos#10477)

Finished means: testALongChatPullBouncesBackUnderTheDots holds the sample read 20 s (longestHold), waits up to 30 s for the dots to go, and a read after the dots ended fails in words before any check that would blame the app; test only; a blind round with no BLOCKER or WARNING; its iPhone run after #10314 is on main shows the test green in both arms.
