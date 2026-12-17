# kosmos#5246: `kosmos start` must not leave a password window up

## Problem
`keychain_note` (install/kosmos) asks `security show-keychain-info` on the direct start path, to tell a person who
started Kosmos over SSH why Claude accounts look signed out. On a desktop with the login keychain locked, macOS
answers that question with a password window, and the window outlives the 3 s cut.

## Measured (throwaway GitHub Macs, macOS 15.8.3 and 26.7.3, same result on both)
| session | login keychain | has a desktop | window drawn by asking | `show-keychain-info` |
|---|---|---|---|---|
| desktop | unlocked | yes | no | rc 0 |
| desktop | locked | yes | no | cut at 3 s (rc 142), window up at +0, 1, 5, 15 and 30 s |
| SSH | unlocked | no | no | rc 36 |
| SSH | locked | no | no | rc 36 |

## Change
Ask macOS first whether this session has a desktop (`SessionGetInfo`, through `osascript -l JavaScript`). Only a plain
"none" goes on to the keychain. No answer means no note.
Each question has its own 3 s cut. A desktop question that hangs ends there, so a start waits longer than 3 s in all only
when "none" comes slowly and the keychain question then hangs; under 6 s at worst.

## Measured after the change (the same two Macs' images, the real function, `security` and `osascript`)
[Run 49975234006](https://github.com/joshualeestone/kosmos/actions/runs/49975234006), the same on both:
| session, login keychain | old code | new code |
|---|---|---|
| desktop, locked | a password window, still up 5 s later | no window, then or 5 s later |
| desktop, unlocked | not run | no window, no note |
| SSH, unlocked or locked | not run | the note, and no window |

## Rejected
- `kosmos-kc status`: silent, but over SSH it reads "locked" while the desktop's keychain is unlocked.
- A new signed helper: more to build and sign for a question `osascript` answers in 0.05 s.
- The SSH variables and `launchctl managername`: already rejected under #2600.

## Weakest premise
That an agent's tmux session on a desktop Mac reads as having a desktop. It does on one fleet Mac.

## Tests
- `tools/test-ssh-keychain-note-2600.sh`: desktop, no answer, no osascript, and a hung question never reach the
  keychain. With the guard removed those arms fail.
- Hosted Macs: above.
- Nothing that asks or locks a real keychain runs on a fleet Mac. The full suite holds such a test
  (`supervisor.ownkeychain-10228.test.js`), so the full suite for this branch runs in CI.
