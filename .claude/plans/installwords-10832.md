# installwords-10832: Gemini and Grok say what they download, and how big

Card: kosmos#10832 (released to Renet Tilley by Liu Kang 12-28). PR #10892 fixed the OpenAI half (served in 0.8.62, seen
on screen 12-16). The card's ask names the Gemini and Grok rows too ("the same panel, so the same line fits them"), and
main still showed "In order to connect to Google Gemini / xAI Grok we need to download the installer."

## The call
keyedInstallAsk (Settings) and the two first-run copies follow GPT's sentence, as Josh's #3731 rule says (GPT's sentence
word for word with the provider's name): "To connect Google Gemini, Kosmos downloads Google's free program: about 20 MB,
kept inside Kosmos." and the same for xAI Grok at about 45 MB. Sizes are MEASURED from engine/runners.js MANIFEST
downloadBytes: gemini-cli 0.61.0 is one 20.8 MB build for every system; grok 1.0.41 runs 41.6 to 49.6 MB across its six
builds, so one figure each fits every system and no platform branch is needed. The Settings box's static text (replaced
by keyedInstallAsk before it is shown) becomes a generic sentence of the same shape.

## Rejected
- Per-platform figures like openaiInstallAsk: the spread is under 10 MB per runner, so one number is true everywhere.
- Fetching /api/runners for the live size: the sentence shows before any fetch, as GPT's does.

## Weakest premise
"Free program": both CLIs are free downloads from their makers' npm packages; using them still needs the person's own
Google or xAI sign-in or key, which the next step asks for, as GPT's sentence already assumes.

## Tests
web.win32-board-copy.test.js: both sentences pinned whole, the fallback, both first-run copies, the old sentence gone
from the page, and each figure within 10 MB of every pinned build of its runner (12 builds read). The three browser
checks that quoted the old sentence now quote the new one. Mutation: Grok at 70 MB reds the test.
