# pkgintel-2792: an Intel Mac is told why Kosmos.pkg will not install (kosmos#2792)

**Problem, seen.** The published package, opened in Apple's Installer on an Intel Mac (macOS 15.8.3, hosted run
50150339597), is refused on the first screen with Apple's sentence only: "Kosmos can't be installed on this computer."
No reason is given. `hostArchitectures="arm64"` makes macOS refuse before anything of ours can speak.

**Change.** `tools/build-installer-pkg.sh`: list x86_64 again, and add an installation check that refuses an Intel Mac
with setup.sh's own sentence, "Kosmos needs a Mac with Apple silicon (M1 or newer)." It still runs before any download.
`tools/test-pkg-arch-gate-1562.sh` runs the check's code against made-up Macs.

**Which way it fails.** It refuses only a Mac whose `hw.machine` is x86_64 and which does not report
`hw.optional.arm64`. Anything unreadable goes on, and setup.sh refuses an Intel Mac later, as it did before #2793.

**Rejected.** A line on the Welcome pane: those words are Josh's own, and an Intel Mac never reaches a readable pane.

**Weakest point.** The check's `system.sysctl` is Apple's, and the test stands in for it. So before this goes to the
pool, a package built from this branch is opened on hosted Intel and Apple silicon Macs (macOS 15 and 26): the Intel
ones must show the sentence, and an Apple silicon Mac must go straight to the Welcome pane with nothing in front of it.

**The question that can sink it.** Installer may put its own alert in front of any package that runs a check ("This
package will run a program to determine if the software can be installed"), on every Mac. If the hosted Apple silicon
photos show it, this branch is dropped: one extra screen for every person is a worse trade than a vague refusal for
the few on Intel (Josh, 12-17: no extra things on a screen). #2792 then closes with Apple's own sentence.
**Measured 12-17 (run 50177094597):** no alert on Apple silicon, macOS 15 or 26: straight to the Welcome page. Intel on
macOS 15 shows our sentence. Re-run after review round 2 (run 50181212893): the same on both.
**Not seen: Intel on macOS 26.** That hosted Mac drew a blank Installer window for a whole minute, without even Apple's
Welcome text, which this branch does not touch, so it cannot show what a person sees. Its log says the check ran and
refused the Mac ("Installation checks failed"). A person on Intel with macOS 26 is the one case left unseen.

**Not in 0.8.65.**
