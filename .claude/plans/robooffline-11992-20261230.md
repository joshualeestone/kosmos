# robooffline-11992: Robolectric reads its Android jar from a Gradle-fetched copy

Card: #11992 (filed and claimed by Mona Lisa, 2026-12-30).

## Finished looks like
android.yml's unit tests no longer depend on Robolectric's own download. The jar comes from
Gradle (retries, cache), the tests run with robolectric.offline=true, and every test passes.

## Cause
Robolectric fetches org.robolectric:android-all-instrumented:16-robolectric-13921718-i7 itself
through MavenArtifactFetcher when the first test class starts, with no retry. One failed
download failed every Robolectric class: 37 or 38 classMethod FAILED in 3 of the last 60
android.yml runs (52012378818, 52033245979, 52739698744 on main).

## Change
android/app/build.gradle: a non-transitive configuration holding that jar, a Copy task into
build/robolectric-jars, and every Test task depends on it and sets robolectric.offline=true and
robolectric.dependency.dir to that folder.

## Checked on this Mac
- Full testDebugUnitTest: 1257 tests, 0 failures, 0 errors; the jar is in build/robolectric-jars.
- Control: dependency.dir pointed at an empty folder, AgentsLogicTest: every test fails with
  IllegalArgumentException at LocalDependencyResolver (the local lookup), never MavenArtifactFetcher.
  So the tests read only the local copy. Restored after.

## Weakest premise
The version is pinned by hand to what Robolectric 4.17 uses for SDK 36. A Robolectric upgrade
that changes it fails every test offline at once. That is loud, not silent, and the comment
says to update it in the same change.
