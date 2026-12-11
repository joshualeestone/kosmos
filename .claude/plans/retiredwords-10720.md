# retiredwords-10720: no "free again" for a retired or removed computer (kosmos#10720)

## The call
Kosmos+ decides per request whether a retired computer's name can be used again (which account asks, how long since
it was retired, whether the address was bought), so a sentence that says it is free was false for some people. The
relay's account page now reads "Retired." (kosmos-relay#918). This repo's surfaces follow:
- iPhone account screen: the retired row reads "Retired."; the list note reads "It stops answering."
- the retire prompt is the server's sentence; the screen's preview sample and the tests copy the relay's new one
  ("type K7QX to retire studio; it will stop answering").
- the board's "Remove this computer" done line drops "Its address is free".

## Not here
- engine/win32uninstall.js's "(the name is free again after a day)": Windows-side, handed to Homer.

## Tests
- ios/LogicTests/account pins "Retired." (mutated back to the old words: FAIL 1 of 163); every LogicTests runner (30)
  passes.
- ios.retired-words-10720.test.js reads the three surfaces and fails on "free again" or "is free" (mutating the board
  line or the iPhone list note back: red).
- UI tests (AccountScreenUITests, TextSizeUITests) follow the new words; they run in iPhone CI.

## Weakest premise
That the old server sentence is gone everywhere this app meets it: until kosmos-relay#918 merges, the coordinator still
sends the old retire sentence, which the app shows as it comes.
