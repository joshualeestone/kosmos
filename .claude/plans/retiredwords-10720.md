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
- ios.retired-words-10720.test.js reads seven strings in four files (the iPhone retired row, list note and retire
  sample; the board's done, confirm and kept lines; the uninstaller's retire block) and fails on the word "free" or
  "freed" in any of them (mutating each surface back to its old words: red).
- UI tests (AccountScreenUITests, TextSizeUITests) follow the new words; they run in iPhone CI.

## Weakest premise
That the old server sentence is gone everywhere this app meets it: until kosmos-relay#918 merges, the coordinator still
sends the old retire sentence, which the app shows as it comes.

## Review 1
- The board's remove confirm (#plus-forget-sure) said "its address is freed" one click before the done line: now
  "This computer leaves your Kosmos+ account. Your devices will no longer reach it. ..."; the browser check
  render-plus-panel-3829 asserts the word is absent instead of present.
- PLUS_FORGET_WORDS.kept ended "cannot sign in again under that name until then", which implies the name comes back:
  now "while it is there, this computer cannot sign in again under that name" (only what is true now).
- install/setup.sh (Mac and Linux uninstaller) said "the name is free again after a day": now "its Plus address is
  retired".
- The source test reads them all with FREE = /\bfreed?\b/i; reverting the confirm, the kept line or the
  uninstaller line turns it red.
- Still promised after this branch: engine/win32uninstall.js:1007 (Windows, Homer's). So the PR says "Addresses
  #10720", never closes it; the card stays open for that line.

## Review 2
- AccountLogic's comment claimed the row matches the web page word for word; that holds only once kosmos-relay#918 is
  deployed, and nothing in this repo can check it. The comment now says so. Until then the iPhone says "Retired." and
  the web page the old sentence.
- Left as is: the retire sample in AccountView stands in for the coordinator's 409 message in the screenshot run
  only (a real run shows what the coordinator sends). It copies kosmos-relay#918's words; no test here can read the
  relay, so the two can drift.

## Review 3
- The kept line said "while it is there"; it now says "For now", claiming nothing about later.
- The uninstaller test reads the whole retire block, not only one line, so a separate "free again" line is caught.
- Until kosmos-relay#918 is deployed, the iPhone's real retire sheet shows the coordinator's own message, which still
  says the name is free again; only the sample run changes here. The PR says so.
