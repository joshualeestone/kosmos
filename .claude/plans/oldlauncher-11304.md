# oldlauncher-11304: remove the old Chrome launcher (kosmos#11304)

## Finished means
The Android app no longer contains `KosmosLauncherActivity` (the pre-#8046 TWA launcher), `LoadErrorActivity` (its
offline screen), the browser warm-up inside it, or anything only they used. The app still builds, every remaining unit
test passes, and `OpenAddressActivity` ("Open my Kosmos") behaves exactly as it does on main today.

## Why this is safe (read on main 2387464098)
- `MainActivity` is the launcher since #8046. `KosmosLauncherActivity` has no intent filter and is not exported; the only
  code that starts it is `LoadErrorActivity`, and the only code that starts `LoadErrorActivity` is
  `KosmosLauncherActivity`. Nothing outside the pair can reach either.

## Change
- Delete `KosmosLauncherActivity.java`, `LoadErrorActivity.java`, `res/layout/activity_load_error.xml`, and their tests
  `KosmosLauncherActivityTest.java`, `BrowserWarmupTest.java`. Drop both suites from the CI suite list
  (`.github/workflows/android.yml`).
- Manifest: remove both activity entries.
- Resources only the pair used: `KosmosLoadErrorTheme` (light and night), the five `load_error_*` colours (light and
  night), and `loadErrorLogoDescription`. The `loadErrorTitle`, `loadErrorMessage` and `loadErrorRetry` strings STAY:
  `MainActivity`'s own load-error screen uses them.
- `AddressChoice.isSignInUrl` (only the launcher called it) and its test go, and so does
  `HandoffNonce.FRAGMENT_KEY` (only the launcher and its test used it).
- The `twa_splash/` path in `res/xml/filepaths.xml`: only the launcher's TWA splash wrote there
  (`OpenAddressActivity` launches with no splash), so the FileProvider now shares only chat files.
- `OpenAddressActivity` read the launcher's saved nonce through `KosmosLauncherActivity.PREFS` / `PREF_NONCE`. Those
  two constants move into `OpenAddressActivity` with the SAME values (`"kosmos"`, `"handoffNonce"`), so it reads the same
  stored value as before and its behaviour does not change. `OpenAddressActivityTest` follows.
- README and the phone checklist: say the launcher was removed; drop the sections that describe it as present.
  Historical plans and `android/evidence/` stay as they are (records).

## Decided, with the card's open question
The card asks whether `OpenAddressActivity` should still have a full-screen path, since only the launcher ever wrote the
nonce. **Decision: leave its behaviour unchanged in this card.** It keeps reading the same stored nonce; on a new install
nothing is stored, so it opens a Custom Tab with the address bar, exactly as main does today. Removing the full-screen
path is a separate behaviour change and a separate card: #11310.
- Rejected: deleting the full-screen path here. It would change what a person sees, and this card is meant to change
  nothing visible.
- What would change my mind: a device check showing the native shell's "Open my Kosmos" never reaches
  `OpenAddressActivity` at all, which would make the whole activity removable.

## Kept, as the card says
`HandoffNonce` (PushTapProof uses it), `androidbrowserhelper` and `DelegationService` (notification delegation and
`OpenAddressActivity`'s TwaLauncher), the `FileProvider` itself (ChatFileOpener) and the splash drawable and colour
(the launch themes use them).

## Weakest premise
Nothing here was run on a phone or emulator (no device on this Mac; heavy local runs are queued). The build and unit
tests are the evidence; the card's device check (open, sign in, notification tap) stays open for whoever has a phone.

## Tests
`./gradlew :app:testDebugUnitTest` and `:app:assembleDebug` pass; the CI suite list no longer names the two deleted
suites.
