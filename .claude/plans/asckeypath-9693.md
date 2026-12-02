# asckeypath-9693: archive.sh takes the App Store Connect key at its secrets-map path

Card: kosmos#9693. Angel, 2026-12-02 (night shift).

## Problem

`ios/tools/archive.sh --upload` refused any key file not named `AuthKey_<id>.p8`, because altool finds the key only
by that name inside `API_PRIVATE_KEYS_DIR`. The fleet keeps the key under `~/.config/secrets` with another name
(`secrets-map.sh path kosmos-ios`), so TestFlight 79's first try stopped at the name check after a 50-minute queue
turn. Build 78 had worked only from a stray copy of the key outside the secrets folder.

## Finished looks like

- A key at any path and name reaches altool and xcodebuild as `<private dir>/AuthKey_<id>.p8`, where the private dir
  is a fresh `mktemp -d` folder (mode 700) holding only a symlink to the real key, removed when archive.sh exits.
- A key already named `AuthKey_<id>.p8` is passed unchanged (no link, nothing removed).
- The key is never copied.
- An `ASC_KEY_ID` that is not 10 uppercase letters or digits is refused (exit 2) whenever a key is given, named or
  not. It becomes part of a file name, and every App Store Connect key ID has that form, so no working setup changes.
- `ios/tools/test-archive-config.sh` (run in CI by .github/workflows/ios.yml) covers both, and the new case fails
  against the old archive.sh.

## Measured before building

- `API_PRIVATE_KEYS_DIR=<700 dir with the symlink> xcrun altool --list-apps --apiKey 3M63HJVBV7 ...` lists
  io.kosmos.app: altool reads the key through a link.
- The same call with `API_PRIVATE_KEYS_DIR=~/.config/secrets` fails with -43 "AuthKey_3M63HJVBV7.p8 could not be
  found": the name is what altool needs.
- TestFlight 79 (12-02 06:28, Delivery a34e25f7) was archived, exported and uploaded with ASC_KEY_PATH set to a symlink
  named AuthKey_3M63HJVBV7.p8 in a mode-700 folder: xcodebuild archive and export read the key through a link as well.

## Rejected

- Copying the key under the right name: a second copy of a credential outside `~/.config/secrets`, which the fleet
  forbids.
- Renaming the canonical file: the secrets map names it, and other tools consume it by that path.

## Weakest premise

That the link is only needed while archive.sh runs (the trap removes it on EXIT). If a future caller sources
archive.sh or expects the path afterwards, the link will be gone.
