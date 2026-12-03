# mobileblind-9787: page checks whose overflow reads cannot fail under isMobile

Card: kosmos#9787 (Ice Cream Kitty, filed from #9783's review, 2026-12-03).

## Why
On Playwright Chromium, `isMobile: true` widens `innerWidth` to the page's content (measured: a 600 px element on a 390
px page reads 608; `documentElement.clientWidth` stays 390). An assertion comparing an overflow against `innerWidth`
then cannot fail (blind) or has a right edge that moves with the overflow (weakened). WebKit refuses isMobile.
`hasTouch` alone keeps the board's phone and tap rules (hover none, pointer coarse), measured on both engines in #9783.

## What was read
Every page check that sets isMobile and reads innerWidth (19 files). Four were handled in #9783 (phone-taps-5218,
task-taps-5200, streak-6160, ownseal-4658: not affected). The other 15, read arm by arm:
- BLIND: render-newlook-4470 :602 and :625 (contexts :583, :610); render-file-preview-4930 :735 (context :718);
  render-recoveries-5536 :73 (context :28); render-tasks-view-3559 :499 (`scrollWidth - innerWidth`, context :200).
- WEAKENED (a right edge against innerWidth): render-file-preview-4930 :734; render-tasks-view-3559 :309 and :390 (context
  :200); render-reviewerptr-6817 :161; render-recoverynote-5536 :158; render-avatar-crop-6722 :396.
- WEAKENED: render-voice-4409 :928 (`micRight <= vw`, vw was innerWidth at :922, P14 on phoneCtx :508).
- Not affected: room-msgbox-2806 (visualViewport / clientWidth), subback-4586, dm-chatfirst-718, agent-rail-9499,
  mobilenav-4823 (`iw` is only reported; the assertions use pageW).
- render-newlook-4470's main theme loop (the 390 arm at :763, with :958, :969, :1024 and :1198) is moved to hasTouch
  only by #9783's PR #9789, so it is not changed here.

## Change
Drop `isMobile` from the contexts in 7 files; `hasTouch` stays, so they remain touch phones. No assertion changes.
render-voice-4409 keeps isMobile (eight contexts with an explicit phone or iPad user agent and tablet arms); its one
weakened read takes `documentElement.clientWidth` instead of `innerWidth`.
The four `open(browser, w, h, theme, eng)` helpers keep their `eng` parameter for their call sites.

## Left out on purpose
- render-chatbox-phone-4108: needs isMobile for its x1.3 text-size case (-webkit-text-size-adjust, Chromium mobile
  emulation only); its bounds use visualViewport.width.
- mobile-shots.js: a screenshot harness for real phone shots (isMobile + deviceScaleFactor); its overflow audit already
  uses clientWidth. Six on-screen probes there compare against innerWidth (693, 703, 1615, 2268, 4593, 4666); moving
  those to clientWidth is a follow-up, not this branch.

## Verification
Each changed check alone through tools/browser-checks.sh (KOSMOS_BC_CI_ALLOWLIST), before on origin/main and after.

## Weakest premise
That nothing in these arms needs isMobile itself (user agent, 980 px layout, text size). The reader found none stated;
the after-run is what proves it.
