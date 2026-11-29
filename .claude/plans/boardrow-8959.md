# #8959 slice D2c: Settings opens no board page

Card: https://github.com/joshualeestone/kosmos/issues/8959 (master plan 7120473038: "When D lands, `openBoardSettings` and the Kosmos+ `openPage` in SettingsView have no callers left and are removed").

## What changes
- SettingsView: the "Settings on your computer's board" row, its `openBoardSettings` parameter and the unused `openPage` parameter go, and so does the `row(...)` helper they were the last user of. ContentView's call stops passing both.
- The two lines that sent the person to the board say what is really left there: the Computer section (where Kosmos lives, its sounds, permissions and setup), "in Settings on the computer itself". Settings' footer and the Automation screen's closing line (AutomationLogic.Words.elsewhere).
- AutomationUITests: the board row's check flips to "gone", asserted only after scrolling to the footer that sat under it (an absent row in a lazy List is otherwise proof of nothing).

## Weakest premise
That nothing a phone needs is left only on the board's Settings. Measured against the board's nine sections (web/index.html ~19320): Profile (native before), AI Models (D2a), Connections (D2b1; a pasted key is D2b2), Global Skills, AI Policies, Automation, Token Usage, Updates (D1), Computer (left off the phone on purpose). Agents and projects are their own tabs, not Settings.

## Measured
run-automation.sh 229/229, run-settings.sh 46/46, 20 iOS node test files 113/113, app and UI-test typecheck 0.

## PARKED 18:0x CST 11-28 (review round 1): the precondition is not met
- My premise was wrong: the board's Settings has ELEVEN sections, not nine (web/index.html ~19324-19341). The two I missed are not in any plan: **Advanced** (~21277: Undo, Engineering mode, New look, Delete history, Diagnostics) and **Kosmos+** (~20513: the computer's remote-access switch, personal backup on/off and restore, company join and leave). Several are things a person could want from a phone (backup, leave a company, delete history) and are not changes to the Mac itself.
- D2b2 (a pasted key) is not merged yet; without the row a phone could not add a key at all until it is.
- So the row stays. This branch is kept as built; it lands only after D3 (those two sections, natively or with a carve-out decided on the card) and D2b2. Its footer must then name what is really left, in words that cannot be read as macOS System Settings (review: "in Kosmos's Settings on your computer").
- Also to fix then: the orphaned comments at SettingsView.swift:4-11.
