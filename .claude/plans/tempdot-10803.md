# tempdot-10803: a test board's temp or own home pointed into a tool's setting folder opens nothing (kosmos#10803)

Finished means: on a test board, TMPDIR/TEMP or AGENT_WORKFORCE_HOME set to ~/.claude (or ~/.claude-<x>), ~/.codex, ~/.gemini or ~/.claude.json no longer exempts the real settings there; a board kept in another hidden folder still writes its own; the product (not a test board) is untouched.

engine/testboardhome.js: inSettingsOf(root, home) (first segment under the home matching /^\.(claude|codex|gemini)([-.]|$)/), treated like a folder that holds a home in holdsAHome and in the real-temp exemption. Test in engine/testboardhome-10803.test.js with controls; it fails on main.
