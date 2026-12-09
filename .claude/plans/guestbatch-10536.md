# guestbatch-10536: the four guest-path changes as one pull request (kosmos#10536, #10537, #10538, #10540)

Splinter, 17:59 CST 12-08: all four edit web/index.html, so as four pull requests each merge could make the next rebase
and run CI again (up to six extra hosted-Mac runs). They merge as ONE branch, one pull request addressing each card,
with one review round over the combined diff and its own proof (as Kitty did with her deploy batch).

## What it carries (one commit each, applied clean on main 07918c3fbb)
- #10536 (branch guestmembers-10536, review converged in 6 rounds, validated): a guest's Members card says "None of
  your agents are on this project yet." for a project shared by another account. Plan: guestmembers-10536.md.
- #10540 (branch frinvited-10540, 6 rounds, validated): first run's Welcome offers "I was invited to a project", which
  ends setup and opens Join a project (or the Kosmos+ prompt). Plan: frinvited-10540.md.
- #10538 (branch invitepaid-10538, 8 rounds, validated): the copied invitation and the Join prompt say joining needs a
  Kosmos+ account and who to ask for a sign-up code; no price, no code name. Plan: invitepaid-10538.md.
- #10537 (branch signin-10537, built on #10538): "I already have Kosmos+, sign in" under Josh's button on the
  Kosmos+ prompt. Plan: signin-10537.md.

The per-branch proof files are left out; this branch's proof covers the combined diff.

## Finished looks like
One pull request, green, that merges with no rebase between the four; each card's own "done when" holds on the merged
page, and each card gets one comment naming the PR.

## Weakest premise
That the four changes do not interact. They touch different regions except the Kosmos+ prompt (#10538 and #10537,
already built one on the other) and the Join choice (#10540's pjEnterJoin, which opens that same prompt). The
combined review is asked to look at exactly those joins.

## Review decisions
- Round 1: the prompt's sign-in is hidden on a computer the Kosmos+ section last read as signed in, and pressing it
  opens the email step only when /api/remote says not signed in. A computer whose state is not known yet (first run,
  before Settings was opened) still sees it; pressing it there lands on its own Kosmos+ section, which shows its state
  and actions. That is the right place for a signed-in person, so no extra line is added (round 2 asked for one).
- Round 2: the invitation names three codes; one sentence now says the sign-up code is not the invite code below.
  Focus during the sign-in's read is not lost: settingsGo focuses the Kosmos+ section before the fetch starts.
  The sign-up steps line naming the relay's order stays, per Splinter 16:32 (#10538's residual, comment beside it).
- Round 3: PLUS_ENROLLED is written after paintPlus's stale-answer check (an older answer landing last cannot hide or
  show the sign-in wrongly), and the sign-in's own read updates it. render-fed-plus-gate gained arms 8c (Tab trap,
  email step, hidden when signed in) and 11 (first run's invited link, with and without Kosmos+); each was turned red
  by breaking the page (trap without the sign-in; the link's action removed) and green again on the restored page.
  The iPhone line is #10542 (Renet's), not this branch.
- Round 4, deferred with reasons: (a) PLUS_ENROLLED can stay true after this computer is signed out elsewhere until
  the Kosmos+ section next paints; the prompt then hides only the sign-in shortcut, and "Sign up for Kosmos+" lands on
  the same section, painted on arrival, with its own "Already a member? Sign in", so nobody is stuck. (b) The
  .plus-signin-link class stays on the button for its focus ring (outline width and style); the id rule only
  recolours it. Repeats: the relay steps line (Splinter 16:32), the "both" computer ending at sign-in (Josh #4356,
  to be stated in the PR), focus during the sign-in's read (settingsGo focuses the section).
- Round 5: the sign-in's own read no longer writes PLUS_ENROLLED (only paintPlus's newest answer does, which the
  section paints on arrival anyway), and it opens the email step only if the person is still on the Kosmos+ section.
  The Welcome header names the "both" computer exception. The note that the button wording awaits Josh stays in the
  header beside the copy it qualifies, because the header otherwise calls the screen's copy his verbatim. Repeats:
  PLUS_ENROLLED unknown before Settings is opened (round 2; the status poll carries standing, not enrolment), and the
  relay steps line (Splinter 16:32).
- Final validation: only the browser-check surface gate (#2518) was red, on render-membertold-8938 and
  render-pjadd-back-2850; both ran and passed on this branch (the 11-check run at 57d49ac8a8, 497 PASS, 0 FAIL), and
  later commits do not touch fr-work-org or openAddProject. Trailers on this commit say so.
