# playpromote-5793: promote an uploaded versionCode between Play tracks (kosmos#5793)

## Why
#5793 asks for Android releases on their own schedule, with no Mac release. The Play half needs a way to move a build that is already on the internal track to production. `android/tools/play-upload.js` always uploads a new bundle, so a promote was done on 12-28 with an untracked script. This puts that step in the repo, tested.

## Change
- `android/tools/play-promote.js` (new): `--version-code <n> --notes-file <path>`, with `--from` (default internal), `--track` (default production), `--name`, `--language` (default en-US), `--dry-run`, `--package`, `--key-target`.
  - It refuses unless the `--from` track holds the versionCode in a completed release (never a halted or draft one).
  - It logs what the target track holds and refuses a staged, halted or draft release there, since the PUT replaces every release on it.
  - A flag never takes the next flag as its value.
  - After a commit is attempted, every message says committed or unknown, never "nothing was published".
  - It sets one completed release with the notes, at most 500 characters, which is Play's limit.
  - It validates, then commits, or under `--dry-run` deletes the edit.
  - Any failure deletes the edit. If that delete also fails, the first error is still the one reported.
  - After a commit it reads the track back through a fresh edit, deleted afterwards, and fails unless the track shows the versionCode in a completed release. A failed read-back delete is only a line.
- `android/tools/play-upload.js`: exports `mintToken`, `api`, `defaultResolveKeyPath` and `DEFAULTS` so the promote reuses them. No behaviour change.
- `android.play-promote-5793.test.js`: a stub Play API with per-track state, so a commit shows on read-back. It covers: commit; dry run; refusal (with a control); a failed validate; a read-back mismatch; the notes limits; argument refusals; and a failed delete, with a control.

## Out of scope
The site runbook (docs/android-release-runbook.md in the site repo) gets its own PR. Whether the sideload at /android should carry the native app is a product call, not this PR.
