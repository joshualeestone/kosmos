# kosmos#9909, board half: a Cloud machine reports its version and last update

Card: kosmos#9909 (Splinter 11:35 and 11:37, 2026-12-04). The coordinator half is kosmos-relay branch
`cloudversion-9909`, local until the relay reopens after the 0.8.46 promote.

## What changes
- `engine/mac-standing.js`: `kosmosReport(updateModule)` builds `{version, update, abort}` on a Kosmos Cloud
  machine only (`cloudmachine.isCloudMachine()`, injectable with `setCloudCheck`); `fetchStanding` adds it to the
  `/v1/mac/standing` body as `kosmos` when non-null. A person's own computer sends nothing new.
- Field limits: code an integer or null, reason at most 200 characters with absolute paths replaced by `<path>`,
  abort count and reason from the setup.sh marker. A read that throws leaves that field null and never costs the
  standing call.

## Tests
`engine/mac-standing.test.js`: Cloud sends the report, a non-Cloud board sends none (control), limits, path
scrubbing, and a throwing reader. A mutant that drops `body.kosmos` fails exactly the Cloud test.

## Not in this half
Storing, counting and logging (coordinator), and telling the owner (a later step on the card).
