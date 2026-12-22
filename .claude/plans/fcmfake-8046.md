# fcmfake-8046: CI reads a made-up google-services.json (kosmos#8046)

## Goal
Splinter, 12-21 21:51: test the one part of the Android release path that can be tested before Josh's Firebase file
lands. Every release build in CI passes -PkosmosNoPush, so the branch of android/app/build.gradle that reads
KOSMOS_FIREBASE_CONFIG into the FIREBASE_* BuildConfig fields and the google_app_id resources has never run.

## Change
One new step in .github/workflows/android.yml, after the unsigned release step:
- writes two obviously made-up files into $RUNNER_TEMP (project id ci-made-up-not-a-firebase-project), never under
  android/, never committed: one with a decoy app listed before io.kosmos.app, one with only the decoy;
- builds :app:assembleRelease WITHOUT -PkosmosNoPush from the first, and fails unless the release BuildConfig.java
  carries the four made-up io.kosmos.app values, the generated google_app_id resource carries the made-up app id,
  and none of the decoy's values appear;
- control: :app:generateReleaseBuildConfig from the decoy-only file must fail with build.gradle's own
  "has no Android app io.kosmos.app" message;
- removes both files and fails if any google-services file is left under android/.
The header's "what green certifies" says the same in one line.

## Checked before review
- The YAML parses and the step is valid bash.
- Dry run of the step against a stub gradlew that writes AGP's BuildConfig.java and gradleResValues.xml shapes:
  a stub that reads the file as build.gradle does passes; one that ignores the file fails; one that takes the first
  app (the decoy) fails. The stub is a model of AGP's output paths, not AGP: the real paths are proven only by CI.

## Out of scope
The real Firebase file, a signed build, and anything sent to Play.
