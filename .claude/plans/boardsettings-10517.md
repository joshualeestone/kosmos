# boardsettings-10517: the person's settings in a backup (kosmos#10517 slice 2)

**Asked:** Splinter 12-08 12:07 (rooms, DMs, settings), 12:30 (settings are slice 2, same gate), 13:25 (the settings words line).

**Done when:** a personal backup whose accepted words name settings ("your Kosmos settings, and what you told Kosmos about yourself", relay roomwords-10517) takes the person's settings and About you (settings.json, you.json, you-avatar/, agent-stars, agent-language, instruction-adds, styles, policy, limits); a restore on a second computer puts them back, with or without a rooms list, never over one the new Kosmos has; nothing on the never list (permissions, community and marketplace switches, sign-ins, this computer's state, agent profiles) goes or comes back. Proven on throwaway boards with controls.

**Design:** the same `board` root as slice 1 (one data-root root, since two roots on one folder conflict), its `only` list built from the groups the words name (backupboard.rootFor(dataRoot, { rooms, settings })). Rejected: agent profiles, because each names its folder, provider account folders and this install's id, so a restored one is wrong on a new computer.

Stacked on boardbackup-10517 (#10526); opened against main once that merges.


## Review decisions after the rebase onto main (#10526 merged)
Round 4 (opus, blind):
- WARNING settings.json left the computer whole; only restore kept SETTINGS_KEYS. FIXED: the snapshot stores it with
  SETTINGS_KEYS only (backupsnapshot keepKeys, set by backuptick for the board root), and restore still filters.
  Tested on what left the computer (the sealed chunks opened as restore opens them), with a control: without the filter
  the test fails on showDiagnostics.
- WARNING a settings-only backup is refused whole by a Kosmos that already has rooms. DEFERRED, by design: rooms there
  mean that Kosmos is in use (restoreworld's comment above finishBoard), and old settings are not put into a Kosmos in
  use either. The reason given names the rooms, which is what it checked.
- WARNING the left-out lines named rooms, direct messages and settings whatever the backup held. FIXED: backuptick's
  boardWhat names only the groups in the root's list; tested for all three.
- NIT the "no list of rooms" reason named settings even when none came back. FIXED: it names settings only when the
  backup has some.
- NIT two picture.* files inside one backup could both come back. Left: you.savePicture keeps one, so it needs a stray
  file on the old computer.
- NIT setupAssistant's "asked" comes back with it. Left: the person already answered that question; the restore keeps it.
- NIT wordsNameSettings matches any line with "settings". Left: the same rule as rooms; the words are Kosmos's own.
- CONVENTION this plan still listed instruction-adds as backed up. Review 1 removed it (backupboard.js, tested as
  refused); this line records that.
Round 5 (sonnet, blind):
- WARNING settings.json is restored all or nothing, so a new Kosmos that already wrote one would refuse the person's.
  DEFERRED, measured: finishBoard runs only inside the restore (restoreworld.js, opts.board), into the new Kosmos the
  restore itself made, before that Kosmos has started; one already used is refused earlier. The round-trip test
  restores into exactly that Kosmos and gets the settings back.
- WARNING a settings-only backup refused by a Kosmos with rooms: the same as round 4's deferral (by design).
- NIT the slice 2 comment in backupboard.js read badly: rewritten. NITs on two pictures and the words match: as round 4.
Converged: no new actionable finding.
- Final validation red: web.personalbackup-job-7404 requires every engine skip reason to map to page words or be a known could-not-check reason. The new skip for a settings.json that is not a JSON object now uses the existing 'could not be read' (shown as "Kosmos could not check it"), not a new sentence. FIXED.
