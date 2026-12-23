# versioncode7-8046: Android version code 7 for the Play internal-testing build (kosmos#8046)

Liu Kang, 12-23, #8046 task 7: Kitty read Play's internal track at 10:50 CST and it already holds versionCode 6
(name 0.2.0); codes 3 to 6 are all used. Play refuses a bundle whose versionCode it has seen
(docs/phone-push-go-live.md line 452: Play refuses a repeated versionCode), so an AAB built from main at code 6 would be
refused. The signed AAB for internal testing has to carry code 7 or higher.

## Change
- android/app/build.gradle: versionCode 6 -> 7. Nothing else.
- versionName stays "0.2.1", as Liu Kang asked, so the runbook's "bump versionCode and versionName" is followed
  for the code only, on purpose. Play needs only a new code; the name is what a reader sees, and the
  track's code 6 carries the name 0.2.0, so 0.2.1 still reads as newer.
- No code reads versionCode (git grep: build.gradle sets it; android/tools/play-upload.js and its test android.play-upload-4090.test.js read the
  code from the uploaded bundle; the evidence READMEs record past builds). The docs name the version only as
  0.2.1 (android/phone-test-checklist.md), which does not change.

## Not in it
- No build, signing or upload in this PR. The signed AAB is built from main after this merges (Sub-Zero, task 59
  on Kosmos Inside Out), with a check that the AAB says versionCode 7. Pete uploads it.
- This merge is a by-hand exception that Splinter is arranging, noted on #11255 (as #11754 was).

## Checks
- `git diff origin/main...HEAD` touches build.gradle line 65 and this plan only.
- The release build's own check (task 59) reads versionCode 7 from the merged manifest of the built AAB.
