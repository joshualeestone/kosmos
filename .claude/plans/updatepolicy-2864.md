# updatepolicy-2864: let Node's signer update the Kosmos app (kosmos#2864 slice 1, #10082)

## Why

Once the Kosmos app has run, macOS App Management lets only the app's own developer change it. A real update
is made by the board's `runtime/bin/node` (`engine/update.js` `beginInstall` spawns `run-setup` from
`process.execPath`), which is signed by Node's own team `HX7739G8FX`, not Kosmos's `864QZ69GF2`. Measured
12-26 on this Mac with `codesign -dv` (read-only); #10082's production refusal named the same binary.

Consequences today:
- On a stamped Mac an update is refused outright (#10082).
- The in-place `Contents` swap that would keep a kept Dock icon valid (#4249, branch `dock-contents-2864` at
  ed47acdfb2) is refused with EPERM after the app has run (#2864, measured 10-19 and 12-05).

## Change (slice 1)

- `install/setup.sh`, the app Info.plist heredoc (the single source for both the per-install bundle and, through
  `tools/build-kosmos-bundle.sh`, the sealed Developer ID bundle): add
  `NSUpdateSecurityPolicy` = `{ AllowPackages: [864QZ69GF2], AllowProcesses: { 864QZ69GF2: [com.chaoskosmos.kosmos],
  HX7739G8FX: [node] } }`, with a shell comment above the heredoc saying why.
  Our own team is named because Apple's page (read 2026-12-26) says macOS lets same-team software change the
  app and that this key is used "to change the default behavior", and its sample lists the app's own team.
  If the key replaces the same-team default, naming only Node's team would make a marked Mac refuse our own
  signed pkg. Naming our team is what that default already allowed, so it widens nothing. It may narrow:
  if the key does replace the default, our own other signed helpers (kosmos-app, kosmos-se, kosmos-kc) lose a
  right to change the bundle that they never use.
- `install.updatepolicy-2864.test.js`: builds the sealed plist with the build's own awk and fills, asserts
  exactly those keys, teams and identifiers and no others (our team read from `tools/lib/signing-identity.sh`), parses it with plutil on a Mac (the key must sit in the top
  dict), and on a Mac with a real install checks the installed runtime node carries that team and identifier.

## Rejected

- Signing node with our own team: `update_signer_ok` holds node to its installed signer, so every existing
  install would refuse that release; it needs a relaxing release first.
- Repairing the person's Dock after install: edits their settings, treats the symptom.
- Closing as a macOS limitation: the limit is one signer, and macOS has a key for exactly that.

## Accepted residual, and the follow-up that removes it

Team plus signing identifier is the narrowest form Apple's key allows, so any copy of Node's own signed `node`
on the Mac (a nodejs.org pkg, an nvm or volta download) may change the Kosmos app, not only the board's
`runtime/bin/node`. Node is a general interpreter, so that is any local process willing to run it. It is still
narrower than the current advice for a refused update (#10082: allow Terminal under App Management).
Follow-up that removes it: sign the shipped node with Kosmos's own team, so the same-team rule applies and the
key can go. That needs a release that first relaxes `update_signer_ok` for `runtime/bin/node` (the script's
own RECOVERY note), then the re-signed node, then this key's removal. Tracked as #11865.

## Which process macOS judges

`beginInstall` spawns `/bin/sh` -> `run-setup` from the board's node, and the board is launchd's job, so that
node is the responsible process. A person pasting the install line in Terminal gets nothing from this key:
there the responsible process is Terminal, as before.

## Weakest premise

That App Management honours `NSUpdateSecurityPolicy` for a bare command-line binary (node under a LaunchAgent)
as the changing process. Unmeasured: a refusal needs a stamped bundle, and this fleet Mac must not launch the
harness's real launcher into its GUI session.

## Seen when

macOS reads the key from the bundle being CHANGED, which is the installed one. So the update that DELIVERS the
key is judged by the old, keyless bundle and gains nothing from it. The test is two updates on a marked Mac
(one whose app carries `com.apple.macl`): first a build carrying the key is installed, then the board updates
it to a later build, and the system log shows no App Management refusal for `runtime/bin/node`. A refusal on the
first, delivering update says nothing about the key.

A Mac already marked and refused (#10082) stays held (`appManagementHold`) until someone pastes the install line
in Terminal once. That paste installs the keyed build; the next automatic update is the one that should go
through. This release does not repair those Macs on its own.

Then slice 2: revive the Contents swap on current main.

## Validation

Focused: the new test, its four mutants (no key, extra identifier, wrong team, key outside the top dict),
`tools.node-platform-10135.test.js` (the Mac-only list), `tools/test-cut-sign-preflight.sh` (the one-place
team guard, now with a line-scoped allowance for the two policy lines and controls both ways),
`tools/test-pkg-input-guard.sh`, and every test that reads `install/setup.sh` or `tools/build-kosmos-bundle.sh`, plus repo guards. Not run:
`tools/test-install.sh` (it launches the real launcher; not on this fleet Mac).
