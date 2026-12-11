# openaiwords-10831: say ChatGPT where a ChatGPT subscriber looks (words only)

Addresses kosmos#10831, kosmos#10832, kosmos#10834, kosmos#10836.

Found on a walk of the first hour of a person with only a ChatGPT subscription (public 0.8.58). PM's instruction:
one PR, words only. "Say ChatGPT where a ChatGPT subscriber looks; for the download, say who it is from, how big
it is, and that it is free. Measure the size, do not guess it."

## Finished looks like

- Every sentence below reads its new words on the board page and in the engine, and nothing in the repo pins an
  old sentence that no longer exists.
- The targeted node tests that pin these strings pass; every browser check whose literal changed is listed for a
  later run (this branch did not run Chromium).

## kosmos#10831: name ChatGPT

| Where | Before | After |
|---|---|---|
| web/index.html first-run Model step, OpenAI row name | `GPT` | `ChatGPT` |
| same row, subtitle | `OpenAI · works today` | `OpenAI · subscription or API key today` (the Gemini and Grok shape) |
| Settings API-key add, gold box (acct-openai-go handler) | `OpenAI GPT Codex is connected` | `OpenAI is connected` |
| Settings ChatGPT sign-in, gold box (acctOpenaiSubConnected) | `OpenAI GPT Codex is connected` | `ChatGPT is connected` |
| first-run gold box (frPaintOpenai) | `OpenAI GPT Codex is connected` | `ChatGPT is connected` when authMode is `chatgpt`, else `OpenAI is connected` |
| first-run ChatGPT sign-in, interim line (frOpenaiSubConnected) | `GPT is connected.` | `ChatGPT is connected.` |
| create-agent provider menus (d-provider and the create form) | `OpenAI / Codex` | `OpenAI (ChatGPT)` (stored value `openai` unchanged) |

How frPaintOpenai knows the kind: callers now pass `authMode` (`chatgpt` from the subscription connect, `apikey`
from the first-run key add); a cold read takes the account row's `authMode`, which engine/openaiaccounts.js already
returns (`identityFromData`). A caller that cannot tell passes none and the box says OpenAI.

The connect button's accessible name stays "Connect OpenAI" (unchanged; it names the company, which is true for both
ways in).

Left as is, deliberately: `PJ_TALLY` (web/index.html, the project member tally, `['OpenAI', 'openai', 'GPT']`). It
is the short word beside a count of agents by provider ("2 Claude, 1 GPT") and covers agents on an API key as well
as on a ChatGPT sign-in; "GPT" names the model family, which is true for both, where "ChatGPT" would be wrong for a
key. It is not the first-run row's name.

## kosmos#10832: the download line

Before (Settings `#acct-openai-install` and first run `#fr-openai-confirm-t`):
"In order to connect to OpenAI GPT we need to download the installer."

After: "To connect ChatGPT or an OpenAI API key, Kosmos downloads OpenAI's free program: about N MB, kept inside
Kosmos.", where N is this system's measured size. (Review 1: both panels show it BEFORE the subscription-or-key choice,
so it names both ways in; the doubled "from OpenAI" was dropped, as "OpenAI's" already says who it is from.)

| Served platform | Size words |
|---|---|
| darwin (Mac) | about 155 MB |
| win32 (Windows) | about 180 MB |
| linux | about 170 MB |
| none (unstamped page: file://, a harness) or any other system | about 150 to 190 MB |

Measured sizes (2026-12-11, codex-cli 0.169.0, the builds pinned in engine/runners.js MANIFEST): darwin-arm64
153,831,622 bytes; win32-x64 187,002,407; win32-arm64 175,339,080; linux-x64 167,001,509; linux-arm64 171,743,625.
The page knows the system (the served `<meta name="kosmos-platform">`, via `servedPlatform()`, `onWindows()`,
`onLinux()`) but not the architecture, so Windows and Linux each name one figure between their two builds.

How: one helper, `openaiInstallAsk(platform)`, in the platform copy layer beside `onLinux`, returns the sentence;
`paintOpenaiInstallAsk(root)` sets every element carrying `data-openai-install-ask` (both copies) and runs once at
load, right after `applyPlatformCopy`. The markup keeps the unknown-system wording as its static default. The
measurement comment (bytes, date, codex version, re-measure when the pin changes) sits above the helper.

"Kept inside Kosmos": engine/runners.js `managedRoot()` installs runners under `<KOSMOS_HOME>/runners` (installed:
beside app/ and runtime/; from source: `~/.local/share/kosmos/runners`), Kosmos's own folder, not a system location.
No other code generates the OpenAI sentence (`keyedInstallAsk` covers Gemini and Grok only).

## kosmos#10834: the model note

Before: "This account is signed in with ChatGPT, so we cannot list its models here. It will use OpenAI's default.
Sign in with an API key to choose a specific model."

After: "This account is signed in with ChatGPT, so OpenAI picks the model. Its default suits most work."

The other notes in `openaiNoModelsNote` are unchanged.

## kosmos#10836: making-an-agent steps (engine/create.js)

| Before | After |
|---|---|
| step `put the script that starts agents in place` | `got it ready to start` |
| `we could not put the script that starts agents in place, so we have not made it. You can try that name again.` | `we could not get it ready to start, so we have not made it. You can try that name again.` |
| step `let the OpenAI runner work in its folder` | `let it work in its own folder` |
| setProvider trust failure `we could not let the OpenAI runner work in its folder` | `we could not let it work in its own folder` |
| account move trust failure `we could not let the OpenAI runner work in its folder, so nothing was changed` | `we could not let it work in its own folder, so nothing was changed` |

No Gemini, Grok or Windows variant of these labels exists (grep of engine/ for "starts agents in place" and "work in
its folder"); on win32 the supervisor step is skipped entirely, unchanged.

## Out of scope, deliberately

- "Sign in with Subscription" button label: founder's ruling, kosmos#3335.
- The agent card's model line "OpenAI Codex": engine/clilists.js:32 is quoted word for word by
  ios/LogicTests/agentinfo/main.swift:58, so changing it forces an ios/ edit. Its mirrors stay with it:
  web/index.html `runsOnWord` (about line 68484, "modelLine's own words") and `WV_PROVIDER` codex (about line
  37964, the worlds overview). Follow-up.
- Gemini and Grok install sentences (web/index.html 17025, 17092, `keyedInstallAsk`).
- ios/ and android/ copies (separate release rules), not edited:
  - ios/Kosmos/NewAgentPicker.swift:16 and ios/Kosmos/AgentInfoLogic.swift:367 "OpenAI / Codex"
  - ios/Kosmos/NewAgentPicker.swift:408 the old ChatGPT model note
  - ios/Kosmos/ModelsLogic.swift:90, ios/LogicTests/models/fixture.json:509 and :549,
    ios/KosmosUITests/ModelsUITests.swift:33 "OpenAI / Codex" (the engine providerName is "OpenAI", these are iOS-side)
  - ios/Kosmos/BoardLogic.swift:1466, ios/Kosmos/AgentInfoLogic.swift:74 "OpenAI Codex"
  - android/: no copy of these strings (grep).

## Verification

- node --check on every changed .js file (browser checks, engine/create.js, engine/runners.js).
- Targeted node tests (`unset KOSMOS_AGENT_TOKEN; node --test ...`):
  - web.win32-board-copy, web.cloudboard-7640, web.cloudwords-4903, web.cloudupdate-switch-8786, web.update-settle-win32,
    web.firstrun-model, web.account-name-2095, web.firstrun-focus-4082, web.openai-model-errors-2140,
    web.picker-openai-model-2140, web.detail-openai-model-2140, web.accounts-add, web.openai-subscription-picker-2338,
    web.provider-collapse, web.runner-first-979, web.runner-install-refusal, web.teammodel-4935,
    web.firstrun-fractions-1835, browser-checks-reason-grep: 204 pass, 0 fail (19 files, after review 1).
  - engine/create.test.js, engine/create.setprovider-writes-2811, engine/create.trust-configdir-1629,
    engine/create.codex-toml-3439: 268 pass, 0 fail.
- web.win32-board-copy.test.js (two new tests, kosmos#10832): 43 pass, 0 fail. One pins each system's sentence whole
  (from the served meta and told directly), the unstamped and unknown-system fallback, both markup copies' hook and
  static wording, the painter, and its call at load. The other (review 1, drift) reads downloadBytes for all five
  pinned OpenAI builds through runners.manifestFor (insisting each arch is its own build, not the x64 fallback) and
  holds each system's figure within 10 MB of every build of that system, and the range around all five. Proven able
  to fail on scratch copies only (no committed edit): linux-arm64 set to 185,000,000 bytes gave "linux-arm64 is 185
  MB, 15 MB from the sentence's "about 170 MB""; the Mac figure set to 140 gave "darwin-arm64 is 154 MB, 14 MB from
  the sentence's "about 140 MB"".
- New assertions: frPaintOpenai names ChatGPT for authMode chatgpt (told directly and read cold) and OpenAI for a
  key; the ChatGPT model note is pinned whole and must not mention an API key; the supervisor failure step is
  matched by its exact new label.
- Browser checks changed but NOT run here (no Chromium on this branch): render-openai-step.js (review 1: computes the
  expected sentence from the platform the served page was stamped with, so it is right on any host),
  render-firstrun-openai-connectbox-2241.js, render-firstrun-openai-sub-2621.js, render-settings-openai-goldbox.js,
  render-firstrun-keyed-connect-3658.js, render-made-endings.js (render-accounts-openai.js: comment only).
