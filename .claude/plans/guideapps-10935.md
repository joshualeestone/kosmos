# guideapps-10935: the Kosmos Guide knows the desktop and phone apps

Card: kosmos#10935 (Josh 12-12 16:56, routed by Splinter 16:57). Owner: April.

## Change
- `engine/roles.js`: a new guide section, `## Kosmos on their computers and phones` (GUIDE_APPS_HEADING /
  GUIDE_APPS_LINES), placed in the setup role before the secrets rule. It names the Mac and Windows downloads at
  installkosmos.com with their requirements, the Terminal line (and that it is the Linux path), the App Store and
  Google Play links, and what a phone app needs (a Mac or Windows PC running Kosmos, Kosmos+ connected there, the
  same account on the phone, approving the phone once on the computer).
- `engine/setup-assistant.js`: `refreshGuideApps`, the same once-at-start append the secrets section uses
  (heading is the marker), for a guide born before this. Called at board start (server.js, beside
  refreshGuideGuards) and from finishAdoptedGuide. Separate from refreshGuideGuards so its return shape, which
  tests pin, is unchanged.
- `engine/guideapps-10935.test.js`: the new guide's text (links, platforms, phone needs, order, control on pm);
  the existing-guide append (kept lines, once, other agent untouched).

## Measured 12-12 before writing (each claim)
- installkosmos.com: "Download for macOS" -> /dist/Kosmos.pkg (bytes start `xar!`), "Apple M1+ Silicon only";
  "Download for Windows" -> /dist/kosmos-win-x64.zip (bytes `PK`), "Windows 10 or later (64-bit)"; page states
  macOS 13.5 or newer; Terminal line `curl -fsSL https://installkosmos.com/setup | sh`.
- setup accepts only Darwin and Linux (`case "$(uname -s)"`), so Linux installs by the Terminal line; no button.
- App Store link answers 200; Apple's lookup returns "Kosmos: AI Agent Manager", Free, minimum iOS 16.0. Its
  description names the needs: a Mac or Windows PC running Kosmos, and a Kosmos+ account; approve the phone once.
- What a phone app does (see agents, message one, answer its question, follow a project): the App Store
  description, read 12-12 ("Tap an agent to read what it has done, send it a message, or answer the question it
  asked. Open a project to follow the conversation"); the Play listing says the same in fewer words.
- Google Play `io.kosmos.app` is a real public listing ("Kosmos", Kosmos Agent Manager, Inc.); a made-up id 404s.

## Rejected
- Folding the append into refreshGuideGuards: changes its `{ rule, guarded }` result that two tests pin.
- Naming a Kosmos+ price: commercial, and it changes; the guide points to the plan by name only.
- Claiming the phone apps work with a Linux computer: neither store listing says so.

## Weakest premise
The links and requirements are a snapshot of 12-12. If the site or a listing changes, the guide goes stale
silently; the test pins the strings, not that they still answer. What would change it: a served-pages check.

## Review
- Opus, round 1: no BLOCKER or MAJOR. Three MINORs taken: the phone line's source added above; a test that
  the section names no price and the phone part no Linux computer; a test pinning both refresh call sites.
- Sonnet, round 2: no findings (converged).

## Checks
- engine/guideapps-10935.test.js + server.guide-secrets-3769.test.js: 23 of 23.
- Mutants: dropping the section from the role fails test 1; making the refresh write nothing fails test 2.
- Mutant: deleting the board-start call fails the call-site test.
