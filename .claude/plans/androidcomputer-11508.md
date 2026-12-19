# androidcomputer-11508 (kosmos#11508)

Android's not-answering words say "Your computer" with no name, and "the computer called X" with one, as the iPhone's do
since kosmos#9064. The error page's heading and sentence are centred when they wrap.

Files: ShellLoadLogic.kt (words), MainActivity.kt BoardErrorPane (centring), ChatLogic.kt (a stale comment), two tests.
Not changed: the board page's own "Your Mac" words (web), which know the computer's platform.
Check: the Android unit tests, and emulator pictures of the page in light and dark from a throwaway branch.
