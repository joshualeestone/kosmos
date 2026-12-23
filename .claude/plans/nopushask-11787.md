# nopushask-11787: no notification ask in an Android build that cannot receive push (kosmos#11787)

## Problem
A release build made with `-PkosmosNoPush` (today's internal build) carries no Firebase settings, so FCM never starts, yet the
Agents list still offers "Get notifications from your agents" (#10105). A tester who allows it gets nothing.

## Call
The card's first option, the safe default whichever build ships: hide the ask when `FirebasePush.configured()` is false.
- `PushLogic.offersAsk` takes a required `pushConfigured`. Required, not defaulted, so no caller can leave it out.
- `rememberNotifyAsk(agentsCurrent, pushConfigured = FirebasePush.configured())`: the Agents tab keeps the build's own answer.
- The debug `AgentsFixtureActivity` passes `true` on purpose: it exists to check the ask itself on an emulator, and a debug
  build is usually made without push.

Rejected: reading `FirebasePush.configured()` inside `offersAsk` (PushLogic is the pure, JVM-tested layer; BuildConfig there
would make the control arm untestable). Rejected: hiding only at a release build type (a debug build with no push has the same
dead ask, and the card's point is a build without settings, not a build type).

The only notification prompt is this card. The mute note on an agent row is about muting that agent, not permission.

## Tests
- `PushLogicTest.aBuildWithoutPushNeverOffersTheAsk`: control (push configured) offers it; without push it is never offered,
  below API 33 with the switch off too.
- `PushLogicTest.theAgentsTabAskUsesWhetherTheBuildHasPush`: pins the default and that the Agents tab's one call does not
  override it.
- Existing offersAsk tests pass `pushConfigured = true`.

## Weakest premise
That `FirebasePush.configured()` is the whole truth about whether push can arrive. A configured build whose Firebase project
is wrong still shows the ask; that is the card's second option (seen arriving on a phone) and is out of scope here.
