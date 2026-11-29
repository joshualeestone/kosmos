# #8959 slice D2c: Settings' board row says what it still opens

Card: https://github.com/joshualeestone/kosmos/issues/8959 (master plan 7120473038: "When D lands, `openBoardSettings` and the Kosmos+ `openPage` in SettingsView have no callers left and are removed").

## What changes
- (Superseded by the rework below: the row and `openBoardSettings` stay.) SettingsView: the unused `openPage` parameter goes.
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

## Reworked 18:3x CST 11-28 after the D3 decision (card 7247978869)
- Kosmos+ on this computer, Advanced and Computer stay on the board (risky or meaningless from a phone: the remote-access switch cuts the phone's own way in, Delete history cannot be undone, pairing, join and recovery codes are done at the computer). So the board row STAYS, renamed to what it opens: "Kosmos+, Advanced and Computer settings".
- Settings' footer and the Automation screen's closing line name the same three, on "your computer's board" (review 1: not "the computer itself", which reads as macOS's own Settings).
- Removed: only the unused `openPage` (and its stale comments); `openBoardSettings` stays. The `row(...)` helper stays (the row uses it).
- AutomationUITests checks the row under its new name, scrolling to it first (as before).
- Measured: run-automation.sh 229/229; 20 iOS node files 113/113; app and UI typecheck 0.
- Review 2 (sonnet): the row opened the board's Settings on Your Profile (native), not on what its label names. A board door `settings-plus` (kosmosAppTab: the same Profile press, then settingsOpen('plus')) lands it on Kosmos+; an older board refuses the name and nothing moves. web.app-tab-6846 checks the door, its menu-open case, a missing Profile item, and unknown settings-* names. The row has a VoiceOver hint that it opens the board.

## Challenge loop ledger
- Round 1 (opus): the slice as first built removed the row though Advanced and Kosmos+ were in no plan (parked; the D3 decision on the card keeps the row for them).
- Round 2 (sonnet), on the rework: MAJOR the row landed on Your Profile, not on what it names: the settings-plus door. M: a VoiceOver hint; a stale plan line.
- Round 3 (opus): MAJOR on an older board settings-plus is refused, and the row opened the board without Settings (a regression): pressScript gives a settings-* name a fallback to plain Settings (Your Profile, as before), checked in ios/LogicTests/main.swift. M fixed: the dead `typeof settingsOpen` guard. M kept: the Profile press paints Your Profile for a moment before Kosmos+ (harmless, replaceState both times); the door test uses stubs, so a future async userpopSettingsGo would need its own check.
- Loop ends here: round 3's one MAJOR is fixed and the reviewer would ship it.
- Measured: run.sh 2797/2797; run-automation.sh 229/229; web.app-tab-6846 16/16; 20 iOS node files; app and UI typecheck 0.
