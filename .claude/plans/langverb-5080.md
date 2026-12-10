# langverb-5080: kosmos#5080 item 4, where Automatic read the agents' language, for a script

Card: kosmos#5080 (Agent language: picker plus measured Windows source), item 4, added 12-10 from the day's Windows
agent feedback on 0.8.55: an agent confirming what "Automatic" resolved to had to read the board's route and the page's
code. Items 1 and 2 are seen; item 3 (other providers) still needs live agents and is not touched here.

## Finished looks like

`kosmos language` on a Mac and on Windows prints the language agents write in, whether it was chosen in Settings or
read by Automatic, and where Automatic read it (the Mac's or Windows's language list, the override setting, or the
region fallback). `GET /api/agent-language` carries the same source as `automatic.via`, so a script can tell a real
read from the fallback without the `sure` flag alone.

## What changes

- engine/personlanguage.js: read() adds `via` to every answer: override, settings, mac-languages, windows-languages,
  fallback. `from` is unchanged, so nothing that reads it moves.
- server.js: the route's `automatic` adds `via`.
- engine/languageline.js (new): the words, used by both CLIs (as engine/accountline.js for `kosmos accounts`).
- install/kosmos: cmd_language, its help line, its --help usage (which reads nothing) and its dispatch.
- tools/windows/kosmos-cli.js: verbLanguage, its usage and its description.
- Tests: cli.language-5080.test.js (the words, read()'s via on every path, the Mac CLI against a stub board, the
  Windows CLI through its seams); the exact read() comparisons in the three personlanguage tests and the route test now
  include `via`.

## Decided

- A text command, not `--json`: the route is already JSON for a script that wants fields, and now carries `via`.
- A read that is not sure is never said as the agents' language. personlanguage.tellAgent then only takes out a block
  an earlier choice in Settings wrote, and only when Automatic was saved; the route's new `saved` says which, and the
  line says "taken out" only then (reviews 1 and 2).
- The override line comes before the could-not-read line, since read() checks the override first (review 2).
- The AGENT_WORKFORCE_PERSON_LOCALE override comes before the choice in read(), so when Automatic's `via` is the
  override, the line names the override as the agents' language whatever the choice says (review 1).
- Board token only, as `kosmos accounts`: the route's GET takes no agent token.
- Weakest premise: that `via` on the cached Automatic read stays right. automatic() caches the whole read() answer, so
  `via` travels with it; a reused fallback is re-read after FALLBACK_MS like before.

## Checked

- cli.language-5080 5/5; a mutation (the dispatch line removed) fails both Mac CLI checks, and they pass restored.
- personlanguage tests, the route test, rules-commands, engine.reachable, fixture/name/brand guards, tmpscope: 98 pass.
- Windows CLI tests 606 pass; cli.* 1744 pass; shell-shape guards 18 pass.

## Not checked

- On a real Windows board: the route's `via` there reads windows-languages (the reg.exe read is tested on the CI
  Windows runner only).
