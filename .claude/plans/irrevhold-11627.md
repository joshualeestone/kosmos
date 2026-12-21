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
- The list, by the command's first words. Before splitting (on && || ; | & and newlines): backslash line joins are
  joined, the lines read once with quotes (and backslash escapes) tracked across lines, nested heredocs closed in order, # comments taken out, heredoc bodies taken out in
  turn (not here-strings, not << in quotes or arithmetic), a heredoc fed to a shell kept as
  its script, a script given to sh/bash/zsh -c or eval and the bodies of $(...), backticks, <(...) and >(...) outside single quotes added as commands, separators inside quotes neutralized, redirects taken out. Each piece skips
  subshell marks, shell keywords (if, then, do, !), NAME=value and wrappers with their own options (sudo, env, time,
  nice, nohup, exec, timeout, xargs, caffeinate, npx, bunx, pnpm/yarn dlx and exec); a cd moves the folder a bare push
  is judged in (~ expanded; a variable or cd - makes it unknown, and an unknown folder is not guessed at). Held: git push reaching
  main/master (a refspec naming it; bare, HEAD or @ on a main/master checkout, following an earlier cd; --all,
  --mirror); gh pr merge; gh release create, upload, edit (an -R/--repo before the subcommand is skipped); npm/yarn/pnpm publish or unpublish as the verb (global options with values skipped; not --dry-run);
  vercel --prod or --target production (not build, ls and other local verbs), promote, rollback, alias set; sendmail, mail, mailx, mutt, msmtp; stripe with
  a writing verb.
- The hook always exits 0 and answers nothing for anything it cannot read: a broken hook must not block more than none.

## Residuals, stated
- A list stands in for a class: a script that pushes (bash publish.sh) passes. Slice 1 catches the direct command.
- Text matching: a command spelled to hide its verb (a variable, an alias) passes. A quoted string is read only
  where a shell would run it (sh -c, $(...)); otherwise its words stay part of the command they belong to, so a
  message that mentions a listed command is not held.
- Other publish and deploy tools are not on the list: changeset or lerna publish, netlify deploy --prod, wrangler
  deploy, firebase deploy. The list is the slice; adding a tool is one line and a test.
- A $'...' string is read as a plain single-quoted one, and a comment ending in a backslash is joined to the next
  line (both fail open). stripe is held for any writing verb, local ones such as `stripe samples create` included.
- A case ... esac branch is not read as a command, and a heredoc body line ending in a backslash is joined to the
  next line before heredocs are found (both rare, both fail open).
- Scripts inside scripts are read four levels deep. A script piped into a shell from a file (cat x | sh) is not seen.
- Stripe is held for every writing verb, test mode included: the hook cannot tell a test key from a live one.
- A subshell's cd, pushd and popd are not undone or followed for the bare-push folder.
- On the PowerShell tool the words are read POSIX-shaped: git.exe, npm.cmd and a quoted program path are not seen.
- A broken install (the switch module cannot load, or the hold script's path cannot ride in a hook command) leaves the
  hold out with no log line; slice 2, which adds the Settings switch, is where that becomes visible.
- A bare push from a feature branch whose upstream is main (push.default=upstream) is not held: only the local branch
  name is read.
- Matched on the Bash and PowerShell tools by the same POSIX-shaped words.
- Claude agents only; other providers until their hooks are wired.
- No UI in this slice: the switch is a file. Slice 2 adds the switch, Allow once, and the default.
