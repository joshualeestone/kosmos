# irrevhold-11627: hold publishing, sending and paying commands for the person's yes (slice 1)

Card: kosmos#11627. Design note on the card (comment 7920410071) has the measurement this rests on.

## Finished means
With the switch on, a Kosmos-launched Claude agent that tries a listed command (publish, send, pay) is refused by a
PreToolUse hook before the command runs, and reads a plain reason telling it to ask its person. With the switch off
(the default in this slice) nothing changes. Tests run the real hook script on every listed shape and on near misses,
and check the settings file carries the hook only when the switch is on.

## Measured (Claude Code 2.1.353, --dangerously-skip-permissions, --settings)
- A PreToolUse deny on Bash: the command did not run; the agent quoted the reason and asked. Control without the hook:
  the command ran. So the hook goes beside the existing PermissionRequest allow in agentpermission.js's settings.

## Decided
- OFF BY DEFAULT in this slice. The fleet's own agents merge, push and publish under Josh's standing ruling, and this
  slice has no "Allow once": a hold that is on by default would strand that work with no way through. Slice 2 adds the
  person's Allow once on the agent's card and the Settings switch, and then turns it on by default for new installs.
  Rejected: on by default now (strands the fleet); a deny rule (no reason text, no way to let one command through).
- The switch is a file (engine/irreversiblehold-setting.js, the keepawake-setting.js shape). A corrupt or unreadable
  file reads ON: this switch fails closed, unlike keepawake, because it is a safety hold (a hold nobody can read must not
  silently lift). A missing file reads off (never configured).
- settingsText reads the switch, so both writers (ensureSettings and agentchat.launchFor) carry the hook with no change
  of their own. Agents pick up a change at their next start, as with every key in that file.
- The list, by the command's first words after taking out heredoc bodies and redirects and neutralizing separators inside quotes and splitting on
  && || ; | & and newlines, skipping subshell marks, NAME=value and wrappers (sudo, env, time, nice, nohup and their
  options): git push reaching main/master (a refspec naming it; bare, HEAD or @ on a main/master checkout, following an
  earlier cd in the same line; --all, --mirror); gh pr merge; gh release create;
  npm/yarn/pnpm publish; vercel with --prod or --target production, or vercel promote; sendmail, mail, mailx, mutt, msmtp; stripe with a writing verb.
- The hook always exits 0 and answers nothing for anything it cannot read: a broken hook must not block more than none.

## Residuals, stated
- A list stands in for a class: a script that pushes (bash publish.sh) passes. Slice 1 catches the direct command.
- Text matching: a command spelled to hide its verb (a variable, an alias) passes, and so does one run inside quotes
  (sh -c "npm publish"), because separators inside quotes are neutralized so a message that mentions a listed command
  stays part of the command it belongs to and is not held.
- Matched on the Bash and PowerShell tools by the same POSIX-shaped words.
- Claude agents only; other providers until their hooks are wired.
- No UI in this slice: the switch is a file. Slice 2 adds the switch, Allow once, and the default.
