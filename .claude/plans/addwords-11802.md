# addwords-11802: the add-a-second-computer words (kosmos#11802, Josh's second ask)

Josh, 2026-12-23 17:28 CST, after adding his second Mac: "those instructions are kind of for setting up your Kosmos
Plus computer and not necessarily for connecting it to your other computers as a second instance. We might just want
to lightly review if the messaging and stuff makes sense." Stacked on addwait-11802 (#11807), which fixes the loop.

## What a second computer shows, read in web/index.html
1. Before sign-in: the Kosmos+ pane, with "Already have Kosmos+? Sign in" at the top.
2. Sign-in: heading "Sign in to activate Kosmos+", then email, code, second step.
3. No free address: heading "Add this computer to your account", then "This account has no room for this computer
   yet. Each computer you add is $20 a month." and "Paying opens the Kosmos+ website. Come back to this window when
   you are done.", then Add this computer.
4. Connecting: "Connecting this computer as <address>..." and "This takes about half a minute."
5. Waiting for the other computer: "Allow this computer from your other one.", three numbered steps naming it.

## Change (web/index.html)
- Step 3's first line is only the price: "Each computer you add is $20 a month." "No room" read as an account that is
  full, a problem, where the person is doing the normal thing for a second computer.
- Step 3's hint: "Paying opens the Kosmos+ website. This window picks it up when you come back." With #11807 a focus
  or a shown window re-reads, so "Come back to this window when you are done" asked for an action the person need not
  take. Not "carries on by itself": the re-reads stop 20 minutes after the panel's last focus or press, so that promised more
  than the page does. The first sentence stays a description, not an order, so the "If this computer used to be ..."
  line that can follow it does not contradict it.
- The HTML placeholder (never seen: the panel is hidden until plusSiBoughtPick writes both lines) is kept in step.

## Not changed, and why
- Step 2's heading "Sign in to activate Kosmos+" is Josh's own words (#3796, 2026-09-25), so it stays word for word.
  "Activate" is the line that reads most like a first computer. It goes to him as one question: "Sign in to Kosmos+"?
- Step 5 already says it is the other computer's turn and names it.
- Step 1 cannot know before sign-in whether this is a first computer, and the sign-in link is already at its top.

## Tests (docs/browser-checks/render-plus-bought-4756.js, paid-by-focus)
- The lead has no "no room" (any case); the hint says "This window picks it up when you come back." and not "come back
  to this window" (any case).
- Measured against #11807's page (its web/index.html with this test): both new checks fail, the price check passes.
- Edge not covered by the hint: a web view that sends no focus and no visibilitychange, more than 20 minutes after the
  panel's last focus or press, does not re-read. Every path the page can see does.

## Weakest premise
That the add panel and the sign-in heading are what Josh read as first-time setup. He did not say which screen. If he
meant the Kosmos+ pane before sign-in (step 1), this change misses it, and that pane is the next to look at.
