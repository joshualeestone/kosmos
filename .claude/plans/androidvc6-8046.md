# androidvc6-8046: Android version code 6 for the Play release (kosmos#8046)

Splinter, 12-14 12:26, step 2 of Angel's Android release plan: the native shell merged as #11101 with versionCode 5 /
versionName 0.2.0, and Play's internal track already holds code 5 (production holds 4, the old web-wrapper app,
0.1.3). Play refuses a repeated versionCode (docs/phone-push-go-live.md), so the release build needs code 6 or higher.

## Change
- android/app/build.gradle: versionCode 5 -> 6, versionName "0.2.0" -> "0.2.1". Nothing else.
- 0.2.1 rather than 0.3.0: the content is the 0.2.0 shell, built again for release; the name only has to be new and
  above 0.2.0 for a reader. No code reads versionName or versionCode (grep: only build.gradle sets them; the
  evidence READMEs record past builds; play-upload.js reads the code from the uploaded bundle).

## Not in it
- No release build, signing or upload: those need the Firebase settings (Josh, step 3) and run on the build machine.
