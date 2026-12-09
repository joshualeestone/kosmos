# chatstate-10565 (kosmos#10565)

## Finished looks like
A Kosmos-made Claude agent whose old launcher gave it its own chat bot starts with that bot's state folder
(DISCORD_STATE_DIR) and with --channels plugin:discord@claude-plugins-official; one with no bot of its own starts with
the chat plugin off and Kosmos's own empty chat folder in its pane, never the default folder and never one left in the
tmux server's environment. Tested from a real pane on a private tmux server whose own environment names another bot's folder.

## Call made
Decide it at every launch from the agent's own folder, ~/.claude/channels/discord-<name> holding a .env (the bot token):
that is exactly what each old launcher pointed DISCORD_STATE_DIR at, and all 18 old launchers on the fleet Mac passed
--channels. Nothing goes into the launchd job, so no writer of the job (register, model change, account move, restart,
an update's plist rewrite) can drop it: the card's "test every writer" premise becomes "nothing a writer writes is read".
The plugin on or off rides the settings file the launch already passes (agentpermission.js), copied per agent with
enabledPlugins discord true or false (so it does not depend on what the account's own settings say, which an account move
changes), so the launch still passes ONE --settings (whether claude merges two --settings flags was
not measured, and measuring it would start a session on the main bot's folder).

## Rejected
- Fields in the job's plist or the agent record: every writer would have to carry them, which is the card's own weakest
  premise.
- A second --settings flag: unmeasured merge behaviour.
- Writing the agent's worker-folder .claude/settings.local.json: that is the person's (and tonight's stopgap's) file.

## Weakest premises
1. The folder name convention, discord-<agent name>. An agent whose bot folder is named differently (the main bot's
   folder is plain "discord") gets the plugin off. Moving the main bot (Splinter) to a Kosmos job would need its own
   rule; that move is not this card (#9535 decides moves).
2. If the per-agent file cannot be written, the launch falls back to the shared permission file, so the plugin is left
   as the account sets it for that launch (an agent that starts beats one that does not), and the supervisor logs it.
   An agent without its own folder still gets Kosmos's empty chat folder; one with its own folder still gets that one.
3. Windows (win32launch) is not changed: no Windows agent has its own chat bot today.
   That covers only the own-bot arm. The OFF arm is not covered on Windows: an agent with no bot of its own still
   launches with the account's plugin setting and default chat folder there (review iteration 15). It is the same
   defect on a different launcher, and nothing on the fleet Mac can run a Windows launch, so it is its own card:
   kosmos#10589.

## What would change my mind
A Claude Code that ignores enabledPlugins from --settings (then the off arm needs another switch), or an agent whose
old launcher had a bot folder but no --channels.

## Review iteration 1 decisions
- Two copies of one bot during a move: the #9535 move order stops the old launcher before the Kosmos job is registered
  (PigeonPete's moves tonight), so this does not guard against both running. If an old launcher is left loaded, its bot
  and the Kosmos job's would both answer; the move runbook owns that order.
- Customers: the off arm covers every Kosmos agent without a bot folder of its own, customers included. Deliberate: a
  customer's agents sharing their one bot (the default folder) would each connect with the same token and all answer
  every message, which is the same defect. Their own main session keeps its plugin; only Kosmos agents lose it.
- Unmeasured: whether Claude Code warns when enabledPlugins names a plugin the account has not installed. Expected to be
  ignored; check one launch on an account without the plugin before calling this served.

## Review iteration 2 decisions
- Measured on the fleet Mac (23:50): the Kosmos-run agents are april, leo, pigeonpete (each with its own bot folder) and
  echo, career-coach, josh (the Guide agent), none with one. Today those three run the plugin on the default folder
  (the main bot's); this turns it off for them, which is the PM's ruling for echo. No Kosmos job uses the default
  folder on purpose.
- An empty DISCORD_STATE_DIR (the shim failed, or the per-agent file could not be written, so the plugin may still be
  on): the plugin (discord 0.0.6 server.ts:39) takes `?? default` only for an UNSET value, so "" makes its folder
  relative to its own working directory, its plugin root, where there is no .env. With no DISCORD_BOT_TOKEN in its
  environment it then exits for want of a token; with the Discord door's token (kept for an agent with no folder of
  its own) it would run as the door's bot, as it did before this change. Read from the source, not run.

## Review iteration 3 decisions and measurements
- The per-agent settings files sit in <data>/agent-chat/, which the #5516 token-only guard now covers whole (beside the
  launchd jobs folder), so a sandboxed agent cannot rewrite its own --settings file. Test: launchpath-5516 W3b.
- Kosmos's Discord door puts DISCORD_BOT_TOKEN into every pane's launch secrets, and the plugin prefers its environment
  over its folder's .env. An agent with its own folder is now handed no door token (other secrets unchanged); an agent
  without one keeps it (its plugin is off; it may use the door for other work). Test asserts both, control run fails.
- MEASURED 23:53 (claude 2.1.340, -p, haiku, DISCORD_STATE_DIR pointed at an empty temp folder so no real bot could
  connect): without --settings the debug log shows `MCP server "plugin:discord:discord": Starting connection`; with
  --settings '{"enabledPlugins":{"discord@claude-plugins-official":false}}' the plugin loads no skills and starts no
  server. So the per-agent file does override the account's enabledPlugins.
- MEASURED: -p with --channels naming a plugin that is not installed exits 0 and answers. Interactive launch with that
  flag on an account without the plugin is still unmeasured; every account on the fleet Mac has it installed.

## Review iteration 4 decisions
- (Superseded in iteration 7.) The plugin prefers DISCORD_BOT_TOKEN from its environment, and an empty value blocks
  its .env, so a token left in the tmux server's own environment would reach an agent with its own folder. Measured 23:57 on the fleet Mac: the server's global environment holds no DISCORD_BOT_TOKEN (and no
  DISCORD_STATE_DIR), and no old launcher exports one (the token lives in each folder's .env).
- Residual, named: the launch now reads whether ~/.claude/channels/discord-<name>/.env exists; the token-only guard does
  not cover that folder. An agent that wrote one would need a bot token to put in it, and an agent holding a bot token
  can already reach Discord without the plugin, so it is left uncovered rather than denying every token-only agent the
  folder the fleet edits by hand. (Corrected in iteration 11: that reasoning misses writing ANOTHER agent's folder.)
- On the fallback paths (shim failed, per-agent file unwritable, an older engine) the door token is kept; the comment
  and this plan no longer claim the plugin exits on them.

## Review iteration 5 decisions
- An agent with no bot folder now gets DISCORD_STATE_DIR naming Kosmos's own empty folder (<data>/agent-chat/
  no-chat-bot, inside the folder the token-only guard covers, never holding a .env), not "". So if a fallback leaves the
  plugin on, its allowlist, approved and inbox files sit there, not in the plugin's install folder (shared by every
  agent and replaced by a plugin update). Empty remains only when the shim cannot run at all.
- The door token is dropped exactly when the launch gets --channels (the own-folder arm), keyed on CHAT_ARGS.
- Left: a per-agent settings file that exists but cannot be read would stop claude (mode 0600, written by the same
  user that runs claude); customers' release-note line goes in the PR body for the release notes.

## Review iteration 6 decisions
- When the chat shim gives no settings file (it could not run, or an older engine has none), the launch now falls back
  to the shared permission file, so the #5406 hook is never lost because of this change. Test: a chat shim that prints
  nothing, beside a real permission shim, still gets the permission file and no --channels.
- The door token is dropped with the supervisor's own remove_launch_secret, not a second copy of its loop.
- Left: two agents whose names differ only by case share a settings file on a case-insensitive disk; agent names are
  plain lowercase on every path that creates one.

## Review iteration 7 decisions
- Iteration 4's "cannot be cleared" was wrong: the supervisor already removes server-global variables with
  /usr/bin/env -u (COMPAT_PREFIX). An agent with its own folder now launches with DISCORD_BOT_TOKEN removed outright, so
  the plugin reads its folder's .env. Test: the private tmux server also holds a token; the own-bot pane sees none, the
  no-bot pane still sees it (control), and the test fails with the removal line deleted.
- The card's per-writer test is replaced by a guard: the supervisor forwards no DISCORD_* variable from its own
  environment (the job's), so no plist writer can enter the decision. Weakest premise: a future writer could still put
  a Discord variable into the pane some other way than the forwarded list.
- The agent-chat folder is created 0700.

## Review iteration 8 decisions
- The two fallbacks are now logged in the supervisor log: the chat shim gave nothing ("its chat settings could not be
  worked out"), and the agent's own file could not be written (the shim prints fallback=1; since iteration 10,
  fallback=write or fallback=name). On the second, an agent
  with no bot keeps the account's plugin setting and the door token for that launch, as named in iteration 2; the log
  line is what makes it visible. Rejected: passing inline JSON to --settings as the stand-in (unmeasured form).
- Test added for an agent with its own bot on a vendor account (the vendor arm's COMPAT_PREFIX already set).
- The empty DISCORD_STATE_DIR on a failed shim is kept: unset would let a folder in the server's environment through.
- Customers: the release-note line (agents without a bot folder of their own no longer load the Discord plugin) goes in
  the PR body.

## Review iteration 9 decisions
- Wording only: the plan's opening lines now match the code (Kosmos's empty folder, not an empty value); the shim header
  counts four lines; launchFor's comment names fallback. A name that is not plain no longer reports fallback (its log
  line would have blamed a write).
- The customer-scope point repeats iteration 1's decision; it goes in the PR body.
- Validation note: the run for iteration 7's commit finished after iteration 8's commit and recorded a pass under that
  tree's hash (the commit-during-a-run false green). It was not trusted; this commit's run is a full one.

## Review iteration 10 decisions
- Every path that leaves the plugin as the account sets it now logs why: the own file could not be written
  (fallback=write), the name is not plain (fallback=name), or the settings file was gone between the shim and the
  launch. For an agent with no folder of its own the door token is not dropped on these paths: they are rare, and it
  may use the door for other work. (An agent with its own folder still gets --channels there, so its token is dropped.) Weakest premise: an account with the plugin on and a door token runs the door's bot on these
  paths, visible only in the supervisor log.

## Review iteration 11 decisions
- A shim that gives nothing now names /var/empty, not "": it holds no token and cannot be written, so a plugin the
  account leaves on fails to keep state rather than writing into its own install folder. (Iteration 2's note that an
  unwritable per-agent file gives an empty value was superseded in iteration 5: that path gets no-chat-bot.)
- Deferred, with the reasoning corrected: an agent that can write ~/.claude/channels/discord-<other>/ could put its own
  bot and allowlist into that other agent's session. Before this change the default folder was just as writable and fed
  every Kosmos agent, so the class is not new or wider. Covering ~/.claude/channels in the token-only guard is its own
  card, kosmos#10590 (the plugin writes access.json there, and whether its server runs inside the sandbox is unmeasured).
- The fallback=write and fallback=name arms of the supervisor are now run by a test; the gone-at-launch line says the
  plugin is left as the account sets it.

## Review iteration 12 decisions
- DISCORD_STATE_DIR is now set for every claude launch, outside the chat block: an engine with no chat shim also gets
  /var/empty, so the server's folder never reaches the pane. Test added.
- A fallback log line on an agent with its own folder says --channels is still passed.
- The agent-chat folder is created 0700 before no-chat-bot, so its mode does not depend on which launch came first.
- Wording: the tests run the supervisor's own block, remove_launch_secret and launch line; the pane-entry secret
  handoff (prepare_secret_entry) is stood in for, so "the door token never reaches the pane" is tested up to that
  handoff.
- The customer release note repeats iteration 1; it goes in the PR body.

## Review iteration 13 decisions
- Customers (raised again): kept as decided in iteration 1. The Kosmos beta has no outside users today (Josh,
  2026-08-19), the change is one commit to reverse, and the PR body carries the release-note line.
- The main bot's plain default folder (weakest premise 1) is noted on #9535, the card that decides moves, so whoever
  moves Splinter to a Kosmos job sees that this rule gives it no --channels.
- agentchat.js joins the #5434 owner-only writer inventory; /var/empty is described as a folder the agent cannot write
  or create (it does not exist on most Linux).

## Review iterations 14 and 15
- 14 found nothing new and converged the first proof (00:28 12-09). Two CI-red fixes then landed after that proof
  (the pane's chat folder in #587's exact set; #587 pins the probe's folder exactly), so the merge pool refused it.
- 15 reviewed the whole branch again: the supervisor's launch note now keeps every cause, and the Windows off arm is
  named and filed (kosmos#10589).

## Review iteration 16 decisions
- The agent-chat and no-chat-bot folders are tightened to 0700 at every launch, not only when first made (mkdirSync
  leaves an existing folder's mode alone); a test loosens both and fails on the previous code.
- The ~/.claude/channels residual from iteration 11 is now filed: kosmos#10590.
- Before calling this served: measure whether Claude Code warns when enabledPlugins names a plugin that is not
  installed (premise listed above), on the fleet Mac after the release, with one agent's launch.

## Review iteration 17 decisions
- The agent-chat folder is tightened on every launch, the own-bot arm included (iteration 16 had done it only on the
  no-bot arm and on a rewrite); a test on the own-bot arm with a current file fails on the previous code.
- The customer release note is in the PR body; Kosmos has no Discord door copy that promises agents chat through it.
