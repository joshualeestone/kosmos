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
