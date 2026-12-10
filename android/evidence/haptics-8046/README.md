# haptics-8046 device check (kosmos#8046 audit item 10)

- Emulator: a private, read-only `moto-g-play-2024-api35` AVD (Android 15, API 35), booted with `-read-only -no-window`
  on console port **5580** through queued-heavy, and stopped with `adb -s emulator-5580 emu kill` when done. (Port
  5580 was outside the build box's port plan, which keeps emulators on 5590 and 5600; later checks use 5600.)
- **No account was signed in.** The app ran `AgentsHostFixtureActivity` (debug only): the real ChatHost over one fixed
  agent, its Mac under `.invalid`, so no request reached any computer and every send failed.
- The phone's Touch feedback setting was switched with `adb shell settings put system haptic_feedback_enabled 1|0`.
- `vibrations.txt`: the "Recent vibrations" lines of `dumpsys vibrator_manager` after each step, with what each was.
