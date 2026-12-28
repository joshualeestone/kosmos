# codexcard-10831: the agent card says OpenAI, not OpenAI Codex (slice 2 of what #10831 has left)

Card: kosmos#10831. Stacked on codexwords-10831 (slice 1, PR #11952), because both touch the same iPhone files.
The card asks: "the person-facing names after connecting say ChatGPT or OpenAI, not Codex (Codex can stay in
technical places)". Johnny Cage's follow-up comment listed the agent card's "OpenAI Codex" as left.

## The call
When an OpenAI agent has no model recorded yet, every surface says "OpenAI" instead of "OpenAI Codex":
- the board's modelLine (web/index.html) and the CLI's copy of it (engine/clilists.js cardModelLine);
- the board's "Runs on" right after a provider switch (runsOnWord, which mirrors modelLine's no-transcript words);
- the worlds overview's provider line (WV_PROVIDER.codex);
- the iPhone's two copies (BoardLogic.swift sort line, AgentInfoLogic.swift modelLine).
With a model known, nothing changes ("OpenAI o3", "GPT 5.6").

Rejected: "OpenAI (ChatGPT)" on the card. The card line elsewhere names the company or the model ("Qwen",
"Gemini", "Z.ai GLM"), and the menu word belongs in menus.

## Left as it is, on purpose
- Josh's own quote in a web/index.html comment ("under the OpenAI Codex").
- Test fixtures that copy the Codex CLI's own banner (">_ OpenAI Codex (v0.149.1)"): that is the program's output.
- engine/openaiaccounts.js's comment naming "OpenAI / Codex" as the old wording.
- "Codex" alone where it names the program, not the provider, which the card allows ("Codex can stay in
  technical places"): the usage line "Codex reports it while an agent on it is working" (web/index.html, the
  program reports usage), "its earlier Codex chat stays with the account it was on" on the agent page and the move
  dialog (that history is the program's own), and the task receipt's tool name (TKR_PROVIDER and the iPhone's
  receiptTools in TaskPageLogic.swift: the receipt names the tool that ran). If Josh wants these to say ChatGPT
  too, that is a further piece on the card.
- Operator scripts that print "OpenAI/Codex" (tools/promote-channel.sh, tools/staging-agent-online-check.sh):
  release tooling, not product text.

## Weakest premise
"OpenAI" alone could read as an API key agent; the same card already says so for a key-backed agent, and the
model name replaces it after the first turn.

## Tests
Pins changed to "OpenAI": web.nomodel-8667, web.agent-sort-4428, web.qwen-agent-5977, web.onemodel-11395,
web.made-before, web.worldview-5393, engine/modelname-4416, ios main and agentinfo suites (including agentinfo's
word-for-word quote of the page's modelLine). Browser checks render-worldview-5393 and render-autohello-switch-2716
updated. engine/clilists.modelline-8665 (page vs CLI parity) goes red when the CLI's copy alone is reverted.
