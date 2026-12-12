# membertold-openai: the membertold-8938 check expects the renamed OpenAI option

## Why
The nightly full page-layer run on main failed render-membertold-8938 on both attempts (card #10870, run 49001086216,
at 662d5790bc): "M2 the options are left as they were" and the three CONTROL "the options are as they were" lines.
#10892 renamed the Add a provider option from "OpenAI" to "OpenAI (ChatGPT)" (web/index.html, three selects), and the
check's `untouched` helper still compared the old text. The check is gated, so the 0.8.60 cut's step 3b would fail.

## Change
docs/browser-checks/render-membertold-8938.js:89, `untouched`: expect "OpenAI (ChatGPT)". Nothing else. The check's
purpose (a company's provider list leaves the options' text and enabled state alone) is unchanged.

## Checked
- The check run alone passes on this branch (all passed, no page errors); main's nightly is the red arm (4 failed).
- The other `'OpenAI'` strings under docs/browser-checks/ are fixture inputs (providerName, agent provider names), not
  expectations of the option's text; the nightly run failed no other check for this rename.

## Weakest premise
That no other gated check compares the option text. The nightly ran every check at the same commit and only
membertold failed on it (mobilenav's red is its known cut-off timing, #10870).
