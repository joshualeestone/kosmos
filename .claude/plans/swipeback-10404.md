# swipeback-10404: the TextSize chat check reaches its older messages without flinging past them

Card: kosmos#10404 (Angel, claimed 12-07).

## Finished means
TextSizeUITests.testAChatOpenedAgainAfterASizeChangeDrawsAtTheNewSize reaches messages 252 and 230 however far one
gesture carries the list. A gesture that lands past the message is followed by one back toward it. The rest of the test
is unchanged.

## What failed (shown, from #9983's run 47876231050, job 146874558510, its screen recordings)
- At 125% the chat reopens on messages 253 to 260.
- `height(app, 252)` used `swipeDown()` while 252 was not hittable. The first swipe flung the list about ten messages
  past 252 (try 1: to 236-243; try 2: to 243-250, with 252 under the working line).
- The loop only swiped further back, so 252 was never hittable and the height came back nil: "an older message could
  not be reached", 3 tries of 3.
- The same test passed on #10352, #10333 and two earlier #9983 heads, so the distance of one swipe varies by run. The
  one red job ran about 40% faster than the passing ones (median per-test time 0.62 of #10352's; passes 0.74 to 1.00),
  so a fast runner, not a busy one, is the better fit. One job cannot settle whether #9983 adds to it; see #10404.

## The change (ios/KosmosUITests/TextSizeUITests.swift only)
- `height(_:_:)` drags about a third of the screen (0.35 to 0.7 of its height), at slow velocity, held 0.4 s at the
  end, so the list does not coast. This is the same drag EarlierDeleteShiftUITests uses.
- Each drag is steered from one snapshot of the screen. If the list has drawn the message, the drag goes toward
  older when it sits above the middle of the window and toward newer when below, so a message covered by the bar at
  the top or the working line at the bottom is brought toward the middle. If it has not, the drag goes toward older
  while every drawn message is newer than it, else toward newer (it was passed).
- The loop gets up to 24 drags, against 20 swipes before. The arithmetic, from the failing run's frames (iPhone 17
  Pro Max, 932 pt tall): at 125% a message with its time line takes about 85 pt, and a drag of 0.35 of the screen
  moves about 325 pt, so about 4 messages a drag. 252 is one message above the reopened screen (1 drag); 230 is 22
  further (about 6). Both are far inside 24, which leaves room for a drag that lands short on a slow runner. The PR's
  own iPhone run is the measurement.

- Each drag prints one line, `TEXTSIZE reach <n> drag <i> older|newer` (the file already prints TEXTSIZE lines), so a
  failure on a runner can be read from the log without the screen recordings that #10404 needed. At most 24 a message.
- Not changed: a message partly under a bar but hittable counts as reached, as before; its frame is the whole frame.

## Tests
- No simulator on this Mac: the test runs on the pull request's own iPhone run ("ui tests (sample board) 2/2", where
  TextSizeUITests sits).
- Local: all 68 KosmosUITests files type-check against the iOS simulator SDK.

## Weakest premise
That a held slow drag does not coast. The identical drag is used by EarlierDeleteShiftUITests for exactly that
reason, but it has not been measured on a loaded runner. If it overshoots anyway, the steering still
brings it back. It costs drags, not the test.
