# Plan: #3723, tell the person about a blocking account problem where they look

## Finished looks like
When an agent is stopped by its account (out of credits or a usage limit, a sign-in that stopped
working), the person learns it without opening Advanced:
- the agent's card names it in plain words (for Codex too, which today reads Idle or Can't tell);
- the agent's own Direct Message thread shows one Kosmos line saying what happened and the one thing
  to do, with the link, for as long as the problem lasts, and it goes away when it is fixed;
- the person's project manager is told once per incident, in its own conversation, so it can say so.
Screenshots of today's display and the new one go on the card for Josh.

## Why
Josh 2026-09-25 06:55, relaying a user: "Today I ran out of open AI credits for the first time. And I
couldn't figure it out. Then I found the advanced window on my primary agent." Josh: any project
manager should surface it immediately, as well as the agent.

## Measured (2026-09-25, before building)
- Codex (0.x installed here) shows these, read from its own program text:
  "You've hit your usage limit. Visit https://chatgpt.com/codex/settings/usage to purchase more credits",
  "You've hit your usage limit. Upgrade to Plus to continue using Codex (https://chatgpt.com/explore/plus)",
  "You've hit your usage limit. To get more access now, send a request to your admin",
  "You've hit your usage limit for ..." then "Try again at ...",
  "Your workspace is out of credits. Ask your workspace owner to add more.",
  "You've reached your workspace credit limit".
  Kosmos recognises none of them: a Codex pane's classify arm knows only needs_you, working and idle.
- Claude: rate_limited exists for two phrasings ("reached your ... limit", "/usage-credits");
  auth_failed exists; connection_lost exists with the #3410 self-heal.
- The DM thread has no Kosmos-voice row. The closest match to "one line, cleared when resolved" is
  chat.withQuestionRow, a synthetic row computed on each read and not stored.
- There is no "primary agent" field. The manager is profile.reportsTo if set, else a project's
  default agent (chat.defaultAgentFor: the member whose role reads like a manager).

## Slices
1. (this PR) Codex usage and credit limits are recognised (rate_limited, runner-aware copy); the agent's
   DM shows a Kosmos line while it is rate_limited or its sign-in is not working (synthetic, like the
   question row, so it is one line and clears itself); screenshots before and after.
2. (next PR) The manager is told once per incident (a sweep with a durable ledger, beside the #3410
   heal sweep), and connection_lost after the self-heal gave up joins the set.
Windows: none of these states are scraped on Windows today (its classify arm knows only busy/idle);
recorded, not built here.
