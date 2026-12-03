# projfind-9761: find an existing project folder by name (kosmos#9761, CLI helper half)

Plan on the card: https://github.com/joshualeestone/kosmos/issues/9761#issuecomment-7365882958

This branch: pieces 1 to 5.
1. engine/projectfolder.js detect(dir): git remote from .git/config (worktrees followed, credentials stripped), package managers from lockfiles, agent setup (CLAUDE.md, .claude, AGENTS.md, GEMINI.md). Read only, no git process.
2. engine/projectfind.js find(name): Kosmos projects, Claude history cwds, bounded walk of discover's roots; never opens Desktop/Documents/Downloads on a Mac (#2125); async, yields to the board every 40 folders.
3. GET /api/projects/find (?name=, ?as=text): same refusals as GET /api/find; a token-only caller sees only its own Kosmos projects.
4. kosmos project find "<name>" in install/kosmos and tools/windows/kosmos-cli.js.
5. One paragraph in the default agent instructions (engine/defaults.js, "Making a project").

Not here: piece 6 (create returns the detection), piece 7 (the board's folder door, Josh's call after #750).
