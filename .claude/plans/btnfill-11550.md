# btnfill-11550: the iPhone main buttons that were system blue (kosmos#11550)

## Why
White text on the main buttons was under 4.5 to 1. The card's table says ten buttons are system blue. Eight are not: they
inherit the app's ink (`Palette.primary`) from the tabs and label themselves in `Palette.card`, 18 to 1 in light and 16 to 1
in dark. Two are shown outside the tabs, so no ink reaches them: Unlock (the lock screen) and Share your invite link (a sheet).
White on system blue is 4.0 to 1 in light and 3.7 to 1 in dark.

## Decided with Mona Lisa (her comment on the card)
No new blue. Both buttons take both halves of the existing pill: the ink fill and the card-colour label.

## What
1. `LockView` and `InviteStepView` set `.tint(Palette.primary)` and label the button in `Palette.card`. The invite sheet's
   second button (Not now, Done) turns from system blue to ink with it, as plain buttons are on the tabs.
2. Sample switches, Debug builds only: `KOSMOS_SAMPLE_INVITE=1` and `KOSMOS_SAMPLE_LOCKED=1`.
3. `DesignShotsUITests.testMainButtonsOutsideTheTabs`: both screens in light and dark, with each button's brightness read.
4. `ios.main-buttons-11550.test.js`: every `.borderedProminent` label is the card colour, and the two views set the ink.

## Not in this card
The marketplace's Add this agent: PigeonPete changes it in PR #11547, where its file is.

## Notes
- The lock screen is off in every build today (`requireBiometricUnlock = false`), so only the invite button changes for anyone now.
- Stacked on missedpill-10153 (PR #11546): both change DesignShotsUITests and its count.

## Weakest premise
The brightness bounds (above 0.65 in dark, below 0.38 in light) are computed, not yet measured on a simulator.
CI's first run prints the real values.
