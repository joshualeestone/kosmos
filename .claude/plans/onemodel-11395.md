# onemodel-11395: no model block for an agent whose model the agent page cannot change

Card: kosmos#11395. Ruling: Josh 12-17 10:21, "absolute simplification so we're not showing extra things or offering up
extra things unless it's somehow vitally important to the use of the application"; Splinter 10:28 named this block.

## What a person saw
An agent on Qwen, DeepSeek, Z.ai GLM, MiniMax, Kimi, AWS Bedrock, Gemini, Grok, Antigravity or Meta Muse showed a model
block on its page that it cannot use: a disabled menu with one option ("Runs on ..." or "... picks its own model"), a
Change & Restart button that is always held down, and the line "Changing the model restarts the agent ...". The model is
already in bold on the Runs on card above it.

## What changes
- `oneModelAgent(a)` in web/index.html is the one rule: a codex agent on an Alibaba (Qwen) account; a non-codex agent on
  a DeepSeek, GLM, MiniMax, Kimi or Bedrock account; and the gemini, grok, antigravity and muse runners. It is the old
  one-option branch's own condition (isQwen, isVendor and the four runners), moved into a function.
- `paintModelPicker` hides the whole model step for it, as it already did for a never-recorded agent (#5491) and, on
  bedrockfix-9760, for Bedrock alone. `paintProviderPicker` and `fillSwitchAccounts` hide the restart line on the same rule.
- Removed, not left unreachable: the one-option branch that painted the menu, its `isQwen`/`isVendor` locals, and
  `menuRunsOn` (its only caller was that branch).

## Built on bedrockfix-9760
This branch started at bedrockfix-9760's head (dee064678d), which carries the Bedrock-only hide this widens. That PR
(#11432) merged and the branch was rebased onto main, so the diff and the proof cover only this change.

## What was checked before building (card comment 16:34 UTC)
- The Connect an API key button (`#d-model-connect`) is shown only by `paintOpenaiDetailModel`, for a ChatGPT agent, which
  never takes this branch. Hiding the block removes no way in.
- The sign-in and cannot-run messages are written to `#d-account-msg`, not to the model block.
- Antigravity's sign-in hint is on the create form (`create-model-why`), not on the agent page's model block.

## Tests
- web.onemodel-11395.test.js (new): every one-model provider is one-model; controls that keep the block (Claude, Claude
  with no account, OpenAI Codex, codex on a vendor account); the three hides read the one rule; the one-choice menu and
  menuRunsOn are gone. Perturbations: dropping DeepSeek from the rule turns the first test red; counting every agent as
  one-model turns the control red (and the Qwen test's control).
- web.qwen-agent-5977.test.js: a Qwen agent gets no OpenAI picker and no model block; control, an OpenAI agent gets both.
- web.made-before.test.js and engine/modelname-4416.test.js: pins moved from the old menu to the new rule.
- docs/browser-checks/render-muse-signin-3939.js: a Muse agent has no model block; control, a Claude agent on the same
  page keeps it.

## Weakest premise
That no agent in the old one-option branch had `a.provider === 'openai'`. The old code checked the OpenAI picker first,
so such an agent would have got the OpenAI picker; now it is hidden. No runner in the branch is an OpenAI one, and the
vendor accounts are claude agents, so I know of no such agent. If one turns up, it should go to the OpenAI picker.

## Design review
Mona Lisa reviews the agent page for a Gemini agent and a DeepSeek agent (block gone) and a Claude agent (block kept).
The shots come from three screens this branch adds to docs/browser-checks/mobile-shots.js: agent-page-claude-11395,
agent-page-gemini-11395 and agent-page-deepseek-11395. Each stubs /api/status (so each carries `noServiceWorker: true`)
to make the sample agent a recorded agent of that kind, waits for Runs on to name its model, then for the block to be
shown (Claude) or hidden (the other two).
