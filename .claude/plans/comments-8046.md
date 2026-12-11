# comments-8046: two stale comments on the Android agents slice (kosmos#8046)

Asked by Liu Kang (m8295) after #10042 merged into android-shell-8046 (9803923a40).

## Finished looks like
- The `Agents.pushOpened` KDoc says what the function does at this head: Agents arm opens the page as a board page
  over the list; any other tab returns the state unchanged and selects no tab; real callers named.
- The `signedOutThrough` comment no longer says the tap is kept across recreation (only the count is, since the
  rotation fix), and does not claim the save is needed when it changes no answer today.
- No code line changes; ChromeClientGuardTest's exact line untouched; Gradle unit tests green through the heavy queue.

## Out of scope
- Raiden's second #10042 note (a tap on a native Projects tab should select the WebView's tab): rooms-8046.

## Weakest part
- "Every other tab shows the WebView today" is true at this head and goes stale when rooms-8046 lands; the KDoc says
  so in words (a native tab needs its own step) rather than naming an unmerged function.
