# phonelines-10857: the iPhone draws Start's wake hello as Kosmos's line (kosmos#10857, iPhone half)

Android's half needs no code: the Android app is a Trusted Web Activity that shows the board's own page, so PR #10855
covers it. #10858 (the held room post), first built on this branch, moved to PR #10881; this branch was rebuilt on
main with #10857 only (12-11 17:30), so the two PRs touch different code.

## Finished looks like
- In an agent's chat on the iPhone, a row with no sender, `automatic: true`, text exactly `hello` and no file is drawn
  as Kosmos's quiet line in the board's words (#10835, PR #10855): "Kosmos said hello to wake <name>.", "... It may
  not have reached them.", or "Kosmos tried to say hello to wake <name>, but it did not reach them. <reason>"
- A hello the person types stays their own message. A reply quoting the wake names Kosmos.

## Decided
- The wake is recognised by its shape, as the board does, so stored rows read right; the iPhone's own wake request
  (AgentInfoLogic) is unchanged, since its logic test pins it.
- Main's #10699 (answer buttons) reads `automatic` on the person's rows so an automatic row does not close an agent's
  buttons. The wake row is now Kosmos's line, which that rule already passes over, so the buttons behave the same;
  any other automatic row from the person keeps `automatic` as before. Weakest premise: that no other code keys on the
  wake row being the person's (a search of ios/Kosmos finds only openOptionsRow reading `automatic`).

## Review 1 changes
- #10699's "automatic row" test used an automatic "hello", which is now the wake, so its exception went untested. Its
  row now says other words; removing `!row.automatic` turns it red.
- Recognition matches the board on a null attachment (no file) and on `automatic` being true itself.
- Deliberate differences from the board: the iPhone does not treat a `question` or `kosmos` row as the wake (neither
  is stored that way today); and after a wake the iPhone still offers Try again on an earlier failed message, since
  the wake is not the person's newest message (the board counts it there, a logged nit on its side).

## Review 2 changes
- Controls for the question and Kosmos-kind exclusions, each with no sender, so each can fail on its own.
- Left, stated: chat search matches the stored text ("hello"), not the drawn line; a stored wake row no longer settles
  a pending "hello" the person typed (intended: the wake is not their send).

## Review 3 changes
- A null attachment is no file for the row's file line too (it drew a file line over the wake). Tested on what draws.
- Decided: a wake after an agent's question no longer counts as the person's answer to it (the wake is not an answer).

## Review 4
- No blocker, no warning. Stated: a wake that did not reach the agent is Kosmos's "did not reach them" line, with no
  Try again on it (as the board); the person starts the agent again to send another. The null-attachment change also
  lets any row with `attachment: null` draw as an ordinary bubble with its failed and Try again handling, which agrees
  with parseAttachments.

## Known limits
- Shared with the board: a script forwarding the person's outside chats (#8864) that forwards exactly "hello" is drawn
  as the wake.
- Words follow the open board PR #10855; if its words change in review, these follow.

## Verified
- ios/LogicTests/run.sh: PASS 3171/3171 (17 #10857 checks, all #10699 checks).
- Whole app type-checked for iOS 16 (swiftc -typecheck; no simulator, no xcodebuild).
- The UI run is the hosted Mac's after push.
