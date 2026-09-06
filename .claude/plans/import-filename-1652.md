# import-filename-1652: recognize an agent file by its NAME (FAMILY-4)

## The problem
The fourth create-an-agent option (#1652) imports an existing agent file. Import
recognizes two things today: a Kosmos export (a `---` header with `kosmos: agent`),
and a raw instructions file whose CONTENT introduces an agent (a "You are ..." line,
#4). But a real agent file can have neither: a `CLAUDE.md` (or `AGENTS.md` /
`GEMINI.md`) that is a role-first brief or a bare instructions dump with no "You are"
line is rejected as "not an agent", even though its NAME is definitionally a provider
agent-instructions file. This is the follow-up Splinter approved deferring when the
INTRODUCES half of #4 shipped in #2342.

## The change
`engine/agentfile.js`:
- `AGENT_FILENAMES = /^(?:CLAUDE|AGENTS|GEMINI)\.md$/i` -- the exact per-provider
  agent-instructions filenames (Claude -> CLAUDE.md, OpenAI/Codex -> AGENTS.md,
  Gemini -> GEMINI.md), basename, case-insensitive.
- `importAgent(text, deps)` reads an optional `deps.filename` and threads it into
  `importFromInstructions`.
- `importFromInstructions`: on the no-header path, when the content does NOT introduce
  an agent but the filename is a recognized provider agent file, recognize it and
  offer-to-name (return `recognizedFromFilename: true`, `needsName: true`, empty
  name/displayName), instead of rejecting.

`server.js` `/api/agent-import-file` (the disk-file import route) passes
`filename: path.basename(file)` and forwards `recognizedFromFilename`. The paste
route `/api/agent-import` has no filename and is deliberately unchanged.

No `web/index.html` change: the UI does not branch on these flags; an empty name
already drives the create form's name prompt (offer-to-name), same as the content
path.

## Decisions
- **Exact filenames, not any `*.md`.** #4's CONTROL is that arbitrary markdown must
  never be swept in, and a name is a weaker signal than an intro line, so recognition
  is admitted only for the three names that mean "agent". Rejected: accepting any
  markdown, or any file with a `#` title.
- **`recognizedFromFilename`, not `recognizedFromContent`.** Reusing the content flag
  would be a false claim about HOW the file was recognized. The distinct flag is
  honest; the empty name drives the same form prompt either way, so behavior is
  unchanged for the UI (which ignores both flags today).
- **No-frontmatter path only.** A file with a present-but-non-Kosmos `---` header
  stays the ambiguous strict-refusal case (a botched export vs. unrelated
  frontmatter); FAMILY-4 does not reinterpret it, matching where the INTRODUCES
  recognition already lives.
- **Paste route unchanged.** A paste has no filename, so it cannot be filename-
  recognized -- correct, and it keeps the change to the one route that has a real path.

## Weakest premise
The realistic value is narrow: a CLAUDE.md/AGENTS.md/GEMINI.md almost always contains
a "You are" line, so the content path (#4) already catches it; FAMILY-4 only helps the
file that is named as an agent file but whose text names nobody. It is a correct,
low-risk increment rather than a high-frequency fix. What would change the scope: if a
provider ships a different canonical instructions filename, the AGENT_FILENAMES set
must grow (the set is the single place to change).
