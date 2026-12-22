# talkstrings-11677: iPhone 1.1 pre-review check (Splinter 12-22 17:00, on Josh's 16:52 go to submit 1.1 after the Duo)

## Finished means
Before 1.1 goes to App Review, the reasons iOS shows when it asks for the microphone and speech recognition are true
for everything 1.1 does with them. The privacy notes record what 1.1 sends (Talk mode, dictation, GIF search words). The
one public answer this changes (Search History on the App Privacy label) is set out for Josh with a recommendation.
Nothing is submitted, and nothing changes on the App Store Connect version.

## What the check found (measured 12-22)
- Speech reason said "Your message is not sent until you send it." Talk mode (kosmos#11644) sends by itself after a
  pause (`TalkLogic.swift`: "when they stop, a short quiet starts a visible countdown; at its end the words are sent").
  A purpose string that is false for a feature is a Guideline 5.1.1 rejection risk.
- Microphone reason named only dictation and video. Talk mode opens the microphone too.
- No 1.1 version exists in App Store Connect yet (GET /v1/apps/6824041543/appStoreVersions: only 1.0 READY_FOR_SALE).
  1.0's review details (demo account required, name and password set, contact set, notes) carry over when 1.1 is made.
- Coordinator GIF search keeps no search words (kosmos-relay coordinator/src/gifs.rs header, access_log.rs path-only).

## The change
- `ios/Kosmos.xcodeproj/project.pbxproj`: both build configurations' microphone and speech reasons.
- `ios/LogicTests/composer/main.swift`: three checks pin the new wording and the removal of the old promise.
- `ios/store/privacy-label.md`: Talk mode, dictation and GIF search words under "Not collected" (with the GIF path:
  phone to the person's computer to our coordinator to GIPHY, and the picture fetched by the computer); the camera and
  microphone line now names dictation and Talk; the "linked: yes" line points at the proposed exception; UNSURE 7
  (Search History for the GIF words, recommend declare, not linked, with its weakest point) and UNSURE 8 (Kosmos
  Cloud people, older than 1.1) for Josh. Numbered 7 and 8 because main already has an "UNSURE 6, for Josh" in the
  telemetry section.

## Rejected
- Changing the privacy manifest now: it must match the public label, which Josh has not decided.
- Editing the App Store Connect review notes: public under Josh's name and outside "nothing changed on the version";
  a draft goes on the card for Splinter.
- A longer speech reason naming on-device recognition: true, but the reason is read in a system dialog, short wins.

## Weakest premise
That Apple's reviewer reads the speech reason against Talk mode at all. The change is right either way, since the old
sentence is false in Talk mode.

## Measured
- `ios/LogicTests/run-composer.sh`: PASS 153/153 on the branch; with main's project file put back: FAIL 3 of 153
  (exactly the three new checks).
- `node --test ios.privacy-manifest-7352.test.js`: 7 pass.
