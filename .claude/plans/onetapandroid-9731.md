# onetapandroid-9731: "Press Allow on your computer." on Android (kosmos#9731)

## Why
Josh's ruling on kosmos#9731 (2026-12-02 15:49 CST): a new phone that signs in with the email code and the phone
confirmation should not have to match a code on each computer. The computer offers a one-tap Allow for such a
sign-in. The iPhone already says so (branch onetapphone-9731); this is the same rule on Android, so the two phones
read alike.

## What finished looks like
On the Android sign-in's "Allow this phone on your computer" step, a sign-in that finished its second step by a
text on an account already on texts shows "Press Allow on your computer." and, small beneath, "If your computer
shows a code, it is 482913." Every other sign-in keeps the large code and the words about matching it.

## The rule, as built
- `NativeSignIn.oneTapAllow(secondKind)` is true only for `"sms"`. An authenticator code keeps the code words, and
  so do texts set up during this same sign-in (the number step does not go through `second`).
- The flag rides in the step itself: `Screen.Allow(session, oneTap)`. Only `afterSecond` sets it, the Allow poll
  carries it on, and it is saved and restored with the step ("allowtap"). So it cannot outlive the sign-in that
  earned it: Back and a new sign-in make a new Allow step without it. (Review 1 found the first build, a separate
  remembered flag, could go stale that way.)
- The small code line is the body size in the secondary ink, and reads the digits one by one to TalkBack from the
  same sentence builder as the visible words.

## Files
- `android/app/src/main/java/io/kosmos/app/signin/NativeSignIn.kt`: the rule and the two strings.
- `android/app/src/main/java/io/kosmos/app/signin/NativeSignInScreen.kt`: the Allow step's two forms.
- `android/app/src/test/java/io/kosmos/app/NativeSignInTest.kt`: the rule and the strings.

## Base
The Android shell branch `android-shell-8046`, not main: the native sign-in this changes lives only there. Rebased
2026-12-03 onto the shell after signin-8046 (#9781) merged into it; the files were byte for byte the same before
and after the rebase.

## Weakest premise
That the computer side offers one tap for exactly this case (a texted second step on an account already on texts).
The rule is copied from the iPhone's; if the computer's rule changes, both phones change together.
