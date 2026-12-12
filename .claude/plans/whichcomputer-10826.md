# whichcomputer-10826: the board half of kosmos#10826 item 1 (which computer)

Card: kosmos#10826, item 1. Ruling (Splinter, card comment 2026-12-11 17:50 CST): (b) and (c) together. The console
shows the model next to the address ("Mac mini, 2pk4fmrq") and says each computer is named by its Kosmos+ address. The
board sends the model only, never a name the person chose; (a), the computer's own name, is not taken.
The console half is kosmos-relay branch whichcomputer-10826 (one relay push, after this).

## What finished looks like
- On macOS, the daily report (and any change report) carries `computerModel`, this computer's model identifier from
  `sysctl -n hw.model` (for example "Mac16,11"), only when the accepted consent words name "the model of this computer".
- Nothing else about the computer is read or sent: no ComputerName, no host name, no serial, no hardware id.
- Off macOS, after any failed read, or for anything not shaped like a model identifier, the field is left out.
- Tests pin each of those, and the existing body-shape tests still pass (words without the phrase send no model).

## Calls made
- Carrier: the rollup only, not the enroll body. The rollup goes daily and after a join, so computers that joined
  before this ships report it too, and the enroll contract stays as it is. Rejected: enroll (would reach only new joins).
- Gate: a new consent phrase, NAMES_MODEL = /^\s*the model of this computer(?![\w'\u2019])/i (a line that starts with the phrase, not followed by a letter, digit or apostrophe), read from the accepted words each time, as
  NAMES_POLICY is. The coordinator reads the same phrase (consent_names_model) and refuses a model under words that do
  not name it. The line itself is Josh's to approve (Liu Kang, m9781); it is on the card (issuecomment-7639308500).
  This PR does not go to the merge pool before that OK.
- Source: `sysctl -n hw.model`, by absolute path, with a timeout, asynchronously (kept once read; retried 10 minutes after a failure). Rejected: system_profiler
  (prints the serial and the hardware UUID, and the hardware-read guard in engine/computerprint-5532.test.js bans it),
  ioreg (same guard). The identifier is turned into a name ("Mac mini") on the console, so a new Mac needs only a
  coordinator deploy.
- The model is not part of the report signature: it never changes on one computer, and adding it would send a change
  report from every board on the day this ships.
- Families: their words do not change, so a family board never sends it.
- Only the enrolled Kosmos's own rollup carries it; the other Kosmoses on the same computer (sendOthers) do not. The
  model belongs to the computer, which the enrolled Kosmos's report already names.
- Named `computerModel`, not `model`, so it cannot be read as an agent's AI model (agents[].model). The phrase is
  "the model of this computer" with "the", so a line about an AI model "of this computer" does not count.
- A good read is kept for the process; a failed read is retried after 10 minutes (RETRY_MS), and the read is asynchronous.
- MODEL_SHAPE accepts only Apple's model prefixes (Mac, Macmini, MacBook, MacBookAir, MacBookPro, MacPro, iMac, iMacPro,
  VirtualMac) then major,minor, so nothing else can leave as the model. Apple names every Mac since 2022 "MacNN,N", so
  the list should not need upkeep; a new prefix would be left out (no model sent), the safe direction.

## Weakest part
- The identifier-to-name table lives on the console and must be kept up to date as Apple ships new Macs; an unknown
  identifier shows "Mac".

## Validation
- New engine/macmodel-10826.test.js (the read, its gates, and the rollup field under and without the phrase).
- Existing org tests (orgrollup-*, orgenroll-*, computerprint-5532) unchanged and passing.
- Pre-PR validation through the queue (queued-heavy).
- The board's NAMES_MODEL and the coordinator's names_model are the same test (leading space trimmed, any case, the line
  starts with the phrase as whole words), checked by reading both on 2026-12-11. The coordinator refuses a whole rollup
  that carries the model under words that do not name it, so the two must stay in step; the coordinator's
  the_model_is_accepted_exactly_when_the_consent_words_name_it pins the served line.
