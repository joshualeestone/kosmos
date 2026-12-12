# kosmos#10781 slice 1: Kosmos's held copy of Claude Code (off by default)

Finished looks like: with the hold off, nothing changes for anybody (no files, no lines, no arguments). With it on, a Claude agent starts on Kosmos's held copy. The held copy never updates the person's own install, and the agent keeps its own permission hook and chat plugin switch. If the copy cannot be used, the agent still starts on the person's own copy, and the board says which copy it runs and why. The feedback report carries the count, in what is sent. A token-only agent cannot write the held folder.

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
