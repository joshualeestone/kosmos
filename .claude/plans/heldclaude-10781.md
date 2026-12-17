# kosmos#10781 slice 1: Kosmos's held copy of Claude Code (off by default)

Finished looks like: with the hold off, nothing changes in what any agent runs (no files, no lines, no arguments). One deliberate exception: a token-only agent's write guard denies the held folder from this slice on, hold or no hold, so no agent can plant a copy there before a person turns the hold on (the guard only gets stricter). With it on, a Claude agent starts on Kosmos's held copy. The held copy never updates the person's own install, and the agent keeps its own permission hook and chat plugin switch. If the copy cannot be used, the agent still starts on the person's own copy, and the board says which copy it runs and why. The feedback report carries the count, in what is sent. A token-only agent cannot write the held folder.

Slices (Splinter 09:04 "the four slices are right, go"):
1. This one: the pick, the records, the no-update settings, the guard and the board's line. Nothing turns the hold on.
2. Download and check a copy into the held folder (and deny every world's held folder to token-only agents: review 3).
3. The screen check that chooses the version.
4. The setting a person turns on.

Decisions:
- One merged --settings (Splinter 09:43/09:44), written by heldclaude.js rather than agent-chat-config.js, so a start with the hold off is byte-for-byte unchanged.
- Windows is not offered in this slice: isOn() is false on win32.
- The count is sent as the report body's last line, because the send drops the header.

Measured on hosted Linux with Pete's stand-in model (throwaway branch measure-10781-b, deleted after). Runs 48810829788, 48812673487, 48813995651, 48815520057 and 48817335539.

Known difference, to check before slice 4 turns the hold on (review 2026-12-16): a held start runs on a frozen copy of the agent's own --settings file (claude-held/settings/<name>.json). If that original is rewritten while the agent runs (a live chat plugin switch, a permission hook update), and if Claude Code re-reads its --settings file while running, a held agent would not see the change until its next start, while an agent on its own copy would. Neither the re-read nor the live rewrite has been measured. Nothing differs while the hold is off.
