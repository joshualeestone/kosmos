# importsgate-11061: the promote gate routes the external imports question on its code (kosmos#11061, slice 2)

Slice 1 (#11070, merged) gave Claude Code's "Allow external CLAUDE.md file imports?" question the reason code
`external_imports` on the board. #11073 (Baron, kosmos#11050) taught the promote gate that question as its own verdict,
matched on the board's exact sentence. This slice makes the gate match the code, with the sentence as the fallback.

## Change
- `tools/staging-agent-online-check.sh`: `IMPORTS_REASON='external_imports'`. The imports verdict is reached when the
  card's reason is that code, or, only when the card gives no reason, when its sentence is exactly `IMPORTS_BECAUSE`.
  Everything after the match (the fallback-account check before it, the home import line, OpenAI's answer) is unchanged.
- `tools/test-staging-agent-online-check.sh`: the mock's imports state takes `MOCK_IMPORTS_KIND` (coded, coded-reworded,
  wrongcode); four cases; a pin that the gate's code is the one engine/status.js gives `IMPORTS_BECAUSE`.

## Decisions
- **Code first, sentence only with no code.** A board that sends a different code with the same words is naming another
  question, so it is not excused (a refusal, as before #11073). Rejected: sentence OR code, which would excuse that case.
- **The sentence fallback stays.** 0.8.60, the build on production, sends the sentence with no code; a promote of a
  build without #11070 must keep #11073's verdict. Remove it once no build under promotion predates #11070.
- **The code does not relax the import-line rule.** With no `@` line in this machine's instructions the build raised the
  question itself, a refusal, coded or not (a case says so).
- Weakest premise: the pin greps the imports entry's text in status.js (`because: IMPORTS_BECAUSE, reason: '...'`). If that
  entry is reformatted onto two lines the pin goes red though nothing changed; that is the safe direction.

## Tests
- Mock cases: coded -> pass (0); coded with reworded words -> pass (0); the sentence under another code -> refusal (1);
  coded with no import line -> refusal (1). The existing #11050 cases (sentence, no code) still pass unchanged.

## Reviews

| Round | Severity | Finding | Fixed by |
|---|---|---|---|
| 1 Opus | MINOR | MOCK_IMPORTS_KIND not cleared per case, so an exported value would turn the sentence-only cases into coded ones | added to run_case's clear-list and to the caller-exports control; a mutant removing the sentence fallback with the caller exporting coded is caught by 7 cases |
| 1 | NIT | the #11050 comment still said the question is matched on the sentence | reworded: code first, sentence when no code |
| 2 Sonnet | MINOR | the caller-exports control never reaches the imports mock, so it cannot fail for MOCK_IMPORTS_KIND | a case run with the caller exporting wrongcode that must see the sentence alone and pass; a mutant dropping the clear is caught |
| 2 | NIT | the reworded comment ran onto one long line | re-wrapped |
| 3 Opus | NIT | the round 2 re-wrap joined the next sentence, leaving a 186-character line | wrapped; comment lines only, after the suite and pre-pr ran |
