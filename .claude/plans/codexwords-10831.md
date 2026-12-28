# codexwords-10831: the iPhone says ChatGPT where the board does (slice 1 of what #10831 has left)

Card: kosmos#10831 (released to Renet Tilley by Liu Kang 12-28). PR #10892 fixed the board (served 0.8.62) and the
iPhone create picker. Johnny Cage's follow-up comment lists what it left: the iPhone's "OpenAI / Codex" copies, and the
agent card's "OpenAI Codex" everywhere.

## The call (this slice)
- iPhone agent page, switch-provider menu: the OpenAI row reads "OpenAI (ChatGPT)", the board's own d-provider option
  word (ios/Kosmos/AgentInfoLogic.swift SwitchProvider.label), pinned against the board page by the agentinfo suite.
- iPhone Models screen sample build: the OpenAI account's providerName is "OpenAI", which is what the board sends
  (engine/openaiaccounts.js PROVIDER_NAME), so the sample and its UI test show what a real phone shows.
- ios/LogicTests/models/fixture.json: the grouping fixture's made-up "OpenAI / Codex" provider name becomes
  "Somebody else", plainly made up like its "Somebody new" (still distinct from its separate "OpenAI" row, so the
  grouping test means the same thing).

## Not in this slice, and why
The agent card's "OpenAI Codex" (no model known) is pinned by about ten tests across the board, the engine and the
iPhone (engine/clilists.js, web/index.html, BoardLogic.swift, AgentInfoLogic.swift and the agentinfo suite's quote of
clilists.js). It is a separate slice so this one stays iPhone-only and small.

## Weakest premise
"OpenAI (ChatGPT)" in the switch menu also covers an OpenAI API key, as the board's menu already says it for both.

## Tests
agentinfo 361/361 (new check: the switch row equals the openai option inside the board's d-provider select, and no
row says Codex; mutation back to "OpenAI / Codex" reds it; review 1 narrowed it from the whole page to that select), models 113/113, web.models-ios-parity-8959 4/4. ModelsUITests runs in the iOS UI job.
