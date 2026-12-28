# playkey-5793: the Play tools default to the key target the fleet Mac has, and a halted release is never told to be finished (kosmos#5793)

## Why
Both `android/tools/play-upload.js` and `android/tools/play-promote.js` default `--key-target` to `play-upload-service-account`, which is not a target in the fleet Mac's secrets map. The Play key is mapped as `play-uploader`, so a run with no `--key-target` stops with "no credential mapped". And the promote's refusal for a staged, halted or draft production release said "finish or stop it in Play Console first": for a halted release, finishing means resuming a rollout someone stopped on purpose.

## Change
- `play-upload.js`: `DEFAULTS.keyTarget` is `play-uploader`, and the header names it. `play-promote.js` reads the same default.
- `play-promote.js`: the refusal says to finish a staged release, delete a draft, and leave a halted one halted, since this tool will not promote over it, and release the fix there by hand. The site runbook's draft PR says the same.
- Tests: the default is `play-uploader`, read both from play-upload's DEFAULTS and from play-promote's own parseArgs; a halted target's message says to leave it halted and never "finish or stop it". Each test was checked to fail with its change reverted.

## Order
Stacked on playpromote-5793 (kosmos PR #11940); opened after that merges.
