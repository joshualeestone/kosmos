# addintro-9760: Add a provider loses its intro sentence

## Why

Josh, 2026-12-17 10:21, turning down an in-app disclosure box: "absolute simplification so we're not showing
extra things or offering up extra things unless it's somehow vitally important to the use of the application."
Mona Lisa's simplification pass on kosmos#9760 named the Add a provider intro ("Pick which AI provider you want to
connect. Anthropic Claude, ... work today; the rest are listed so you can see what is coming.") as not needed: the
menu already marks what is not ready "Coming soon", and Josh asked for that menu (#770), not the sentence. Splinter
agreed (Mona, 10:25: "The intro sentence above it is yours to cut. Its element has to stay, because Sign in again
writes its own words there").

## What changes

- web/index.html: `#acct-add-in` starts empty and hidden. `acctReauthChrome(true)` writes Sign in again's sentence
  and shows the line; `acctReauthChrome(false)` (the Add a provider door) clears and hides it.
- The code that kept the sentence's list true goes with it: `ACCT_ADD_INTRO`, `ACCT_ADD_INTRO_MUSE`,
  `acctAddIntroWin`, the Windows rewrite in the Qwen block, and the Muse swap at the end of `museAsk`.
- Untouched: the runs-as-you line (`#acct-runs-as-you`), which Mona changes on runsasyou-10228; the policy note
  that follows the intro (#8938) and `aria-describedby="acct-add-in acct-policy-note"` (an empty hidden element adds
  nothing to what a screen reader hears).

## Tests

- web.reauth-1492: the Add door clears and hides the line; Sign in again shows it.
- web.qwen-local-5977: no intro and no Windows rewrite are left on the page; the line itself is still there
  (control).
- web.muse-create-3939: the lifted museAsk no longer needs the intro constants.
- web.membertold-8938: the line's tag may carry `hidden`.
- render-muse-signin-3939: flag off and on, the intro line is hidden and empty; the sign-in-again sentence is still
  left alone.
- Run as well: render-signin-again-11265, render-membertold-8938, render-refreshlogin-5407, render-glm-add-7206,
  web.connect-success-1656, supervisor.keychainwall-10228.

## Weakest premise

That nobody needs to be told which providers work today. The menu's "Coming soon" marks say it option by option,
so the sentence repeated them; if a reviewer finds a provider whose menu option does not say it, that provider's
option is the thing to fix, not this sentence.
