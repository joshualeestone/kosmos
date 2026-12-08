# inviterwall-9852: the inviter's side from a laptop window (#9852)

**Asked (Splinter 12-08 09:31):** walk the inviter's side from another computer, record every refusal and dead end, fix what is not a sign-in rule as small page pull requests with no ios/ change, and give sign-in rule findings to Renet on #9852.

**Done when:** a code typed in the step-up dialog after a sheet's 60 s limit no longer makes the invite sheet (or Remove, Withdraw, Allow) report a timeout over a request that went through; with no dialog the limit still fires; the rule findings are on #9852 (comment 7522268419).

**Steps**
1. Classify every gated route for a ticket window (no code, a code just typed, a code 11 minutes old) by calling remoteStepUpRefusal. Done: 16 at-the-computer, 2 re-ask after 10 minutes, 44 once a day; the everyday routes around an invite all pass.
2. stepUpAwareLimit in web/index.html, used by fedInviteMake and fedActPost. Done.
3. render-stepupwait-9852.js, wired in gated.txt, the README and SITE_COUNTS. Done.
4. Two blind review rounds. Done; see the proof.

**Deferred:** a TimeoutError during the resend's body read (iteration 2, declined with reason).
