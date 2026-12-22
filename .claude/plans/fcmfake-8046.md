# fcmfake-8046: CI reads a made-up google-services.json (kosmos#8046)

## Goal
Test the one part of the Android release path that can be tested before the real Firebase file
lands. Every release build in CI passes -PkosmosNoPush, so the branch of android/app/build.gradle that reads
KOSMOS_FIREBASE_CONFIG into the FIREBASE_* BuildConfig fields and the four Firebase resources has never run.

## Change
One new step at the end of the job in .github/workflows/android.yml (so a red here never skips or hides another step):
- writes two obviously made-up files into $RUNNER_TEMP (project id ci-made-up-not-a-firebase-project), never under
  android/, never committed: one with a decoy app listed before io.kosmos.app, one with only the decoy;
- builds :app:assembleRelease WITHOUT -PkosmosNoPush from the first, and fails unless the release BuildConfig.java
  carries the four made-up io.kosmos.app values, the four generated Firebase resources carry their made-up values (google_app_id, google_api_key, project_id, gcm_defaultSenderId),
  and none of the decoy's values appear;
- control: :app:generateReleaseBuildConfig from the decoy-only file must fail with build.gradle's own
  "has no Android app io.kosmos.app" message;
- on a green run, removes both files and fails if any google-services file is left under android/ (a red run leaves
  them in $RUNNER_TEMP on the throwaway runner).

## Cost (review round 1)
The step adds a second full release build, since the changed settings make nothing up to date, plus one generate
task for the control. It is kept because only a real assembleRelease shows the release guard lets a release through
once settings exist. Measured headroom: the last main run of this job (50955499347, at 79d7e96a11) took 6 min 10 s against its
20 minute cap, so a second release build fits. The first CI run's step time goes on the PR.

## Docs kept true (review round 3)
android/README.md and the guard comment in android/app/build.gradle said CI never sets KOSMOS_FIREBASE_CONFIG; both
now name this step.
The header's "what green certifies" says the same in one line.

## Checked before review
- The YAML parses and the step is valid bash.
- Dry run of the step against a stub gradlew that writes AGP's BuildConfig.java and gradleResValues.xml shapes:
  a stub that reads the file as build.gradle does passes; one that ignores the file fails; one that takes the first
  app (the decoy) fails. The stub is a model of AGP's output paths, not AGP: the step is unproven until its first CI run is green.

## Out of scope
The real Firebase file, a signed build, and anything sent to Play.
