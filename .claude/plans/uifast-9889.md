# uifast-9889: cut the Mac minutes of my slow iPhone UI tests (#9889)

**Asked:** Splinter 12-08 10:57, from Pete's measure (#9889 comment 7523400352): take the slow UI tests on my screens and cut their time without cutting what they check; one PR, ui-ready once at the end.

**Done when:** DiagnosticSwitchUITests makes the same checks with two fewer app launches a run and fewer gestures back to the top, green on CI's UI run from the ui-ready label.

**Looked at and left:** KeyboardSlide (its typing is 1.2 s a piece locally; CI's time is the runner's pace on every step), RoomQuickSends (its 14 s watch and its 3 s, 4 s and 3 s waits are what it checks), EndPull and SendMovesOnce (already wait on state; their time is launches).
