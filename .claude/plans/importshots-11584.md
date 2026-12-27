# importshots-11584: a UI test and pictures for kosmos#11584

Card #11584 (iPhone marketplace: a team chosen after an import kept the imported file's name, words and provider). Its fix,
#11595, is merged and logic-tested (ios/LogicTests/market). Splinter's standing request is the hosted-simulator way for
phone-look cards: a UI test plus pictures on the card, with needs-device staying for a person.

## What this changes
- ios/Kosmos/MarketView.swift (Debug only): KOSMOS_SAMPLE_IMPORT=1 answers the import screen's scan and its file read
  with one sample file (Ledger Helper, provider OpenAI), through the same parsers (Scan.take, parseImported), since
  there is no board on the simulator.
- ios/Kosmos/NewAgentView.swift (Debug only): in the sample store (KOSMOS_SAMPLE_NEWAGENT=market...), a team's detail
  read gets a sample two-member team with the requested key, so the team screen draws its Provider row. Any team or
  single agent picked in the sample opens on that one team; no other test opens a team in the sample.
- ios/Kosmos/NewAgentView.swift (Debug only): the sample picker's OpenAI key always lists one model (GPT-5), not only
  under KOSMOS_SAMPLE_PROVIDER=openai, so Set up moved to OpenAI by the imported file draws a model and an enabled
  Create. No other UI test launches these sample variables, so no existing shot changes.
- ios/KosmosUITests/MarketplaceUITests.swift: testATeamChosenAfterAnImportDropsTheFilesProvider, light and dark.
  Store, Import existing agent, Add to Kosmos on the sample file, Continue to Set up: Provider reads "OpenAI (ChatGPT)",
  which is the control showing the file's pick did arrive. Then Back to the store and the featured team: Provider reads
  "Anthropic / Claude", the person's own (the sample default). Three pictures: the import list, Set up from the file,
  and the team screen after it.
- ios/tools/ui-sample.sh: MarketplaceUITests 1 to 2.

## Decided
- The provider is what the test checks, not the name. The team screen's member names come from the team's own detail,
  not from the draft, so a kept file name never shows there; the draft fields are covered by the logic test.
- Sample answers are fed through the real parsers, not by setting the view's state, so the shot exercises the same
  code a board's answer does.
- Month-End Close is drawn twice in the store (the featured shelf and the Money shelf), so the test taps the buttons
  query's firstMatch; both copies open the same team.
- The Provider row is found among buttons (a SwiftUI Menu with an accessibility label and value), not any element, so
  the row's inner "Provider" text cannot be picked instead.

## Not done
- A real phone, a real board's scan, a real file. needs-device stays on the card.
