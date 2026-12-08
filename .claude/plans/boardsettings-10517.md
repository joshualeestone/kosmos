# boardsettings-10517: the person's settings in a backup (kosmos#10517 slice 2)

**Asked:** Splinter 12-08 12:07 (rooms, DMs, settings), 12:30 (settings are slice 2, same gate), 13:25 (the settings words line).

**Done when:** a personal backup whose accepted words name settings ("your Kosmos settings, and what you told Kosmos about yourself", relay roomwords-10517) takes the person's settings and About you (settings.json, you.json, you-avatar/, agent-stars, agent-language, instruction-adds, styles, policy, limits); a restore on a second computer puts them back, with or without a rooms list, never over one the new Kosmos has; nothing on the never list (permissions, community and marketplace switches, sign-ins, this computer's state, agent profiles) goes or comes back. Proven on throwaway boards with controls.

**Design:** the same `board` root as slice 1 (one data-root root, since two roots on one folder conflict), its `only` list built from the groups the words name (backupboard.rootFor(dataRoot, { rooms, settings })). Rejected: agent profiles, because each names its folder, provider account folders and this install's id, so a restored one is wrong on a new computer.

Stacked on boardbackup-10517 (#10526); opened against main once that merges.
