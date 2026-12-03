# asckey-9693: archive.sh takes the App Store Connect key at its secrets-map path

Card: kosmos#9693. Owner: Angel.

## Finished looks like
`ios/tools/archive.sh --build N --upload` with ASC_KEY_PATH set to `secrets-map.sh path kosmos-ios` (file named
app-store-connect-kosmos-AuthKey_<id>.p8) uploads, with no hand-made link and nothing left behind.

## Design
- When the key's file name is not AuthKey_<id>.p8: a symlink with that name in a fresh `mktemp -d` folder (mode 700),
  pointing at the key's absolute path; used for -authenticationKeyPath and API_PRIVATE_KEYS_DIR; the folder is removed
  by an EXIT trap. The key is never copied.
- A key already under that name is used where it is (unchanged behaviour).
- ASC_KEY_ID must be letters and digits, since it becomes part of a file name.

## Rejected
- Copying the key into the temp folder: a second copy of a credential outside ~/.config/secrets.
- Renaming the canonical file: the secrets map names it; other tools read it there.

## Weakest premise
That altool and xcodebuild follow a symlink to the key. Build 79's workaround was this same symlink, and it uploaded.

## Tests
ios/tools/test-archive-config.sh, with a stand-in xcodebuild that records the key path, what it links to and its
folder's mode during the run: the link is AuthKey_<id>.p8, points at the original, folder mode 700 with one file,
gone after the run, the secrets folder unchanged. Control: a key already named is passed through. A key id with a
slash is refused. Mutations seen red: the trap removed; the old refusal restored.
