# launchbox-10166: six test files stop reading this computer's real launch jobs

Card: joshualeestone/kosmos#10166.

## The fault

`engine/roomhold-agyhold-4588.test.js` went red on the fleet Mac at 12-05 16:12 CST for every branch: its fixture
agents are named `leo`, `april` and `kit`, it does not sandbox the launch folder, and the real launch folder there has
jobs for agents with those names. An account move rewrote one of those jobs, the two real agents stopped sharing an
account, and the per-account cap the test sets no longer applied to its fixtures.

Measured: red three times alone on a branch and on the untouched main checkout; green (31 of 31) with
`AGENT_WORKFORCE_LAUNCH` pointed at an empty folder.

## The change

Six test files that touch per-account logic and already have a `SANDBOX` set `AGENT_WORKFORCE_LAUNCH` to a folder
inside it, on the line after they set the data folder: `engine/roomhold-agyhold-4588`, `engine/roomhold-paused-9735`,
`engine/chat.movedtell-5400`, `engine/ownbounds`, `engine/replynudge-4951`, `engine/status.agyquota-card-4588`.
Only the first was red; the other five read the same folder and are closed before the next account move finds them.

## Not covered

- Four more files name per-account code and set no launch folder, and are not changed: `engine.reachable.test.js`,
  `engine/status.agypoolcard-4588.test.js`, `server.agyquota-4588.test.js`, `server.communityturn-4947.test.js`.
  They build their sandbox another way; each needs its own look. Left on the card.
- No guard stops a new test file from doing the same. A fixture-discipline rule for the launch folder is the real fix
  for the class, and is a card of its own.

## Validation

Each of the six alone (all green, 157 tests), then the pre-pull-request run on the fleet Mac, which this change is
what lets end clean.
