# projcreate-9761: making a project says what its folder already is (kosmos#9761 piece 6)

Branch from projfind-9761 (pieces 1 to 5), whose detector this uses. Plan for the whole card: projfind-9761.md.

## What
- `POST /api/projects` answers with `detected` (the git remote with credentials removed, package managers, agent setup),
  and `detectedNote`: the lines a person or agent should read, written once on the server.
- `kosmos project create` prints those lines after "Created project ...", on Mac (install/kosmos) and Windows
  (tools/windows/kosmos-cli.js). With its own CLAUDE.md, .claude, AGENTS.md or GEMINI.md, the folder is said to
  have its own agent setup, which agents here should work with, not replace.
- An empty, new folder gets no note. An older board sends no note, and the CLIs print nothing extra.

## Decisions
- **On a Mac, a project in Desktop, Documents or Downloads is read; one under ~/Library or on another drive is
  not.** Making the project has already used the folder (resolved, BRIEF.md written), and macOS grants those three
  as whole folders, so reading it raises nothing new. A project under ~/Library (other apps' data, iCloud Drive)
  or on another drive is not read, and the note says so. That is a cautious choice, not a macOS rule: making the
  project there already worked, so reading its top-level files would most likely raise no prompt either (review 5).
  It costs only the note's detail, and ~/Library is where other apps' data sits. A link from the folder into any
  other protected place is never followed, and the folder is read by its real path, so links that pass another
  protected place on the way do not make it read as refused (review 5). Changed twice in review: the first version
  skipped every protected place and printed a false "did not look inside" (review 3); the second allowed the
  folder's whole protected place, which for ~/Library meant other apps' data (review 4).
- **The Mac rule is tested through the route only on a Mac.** The server's call cannot be given a platform, so the
  route-level Documents test runs on darwin; Linux CI runs the same rule through detectForCreate with platform
  'darwin' (review 5 nit, accepted).
- **A git file never sends the board to another computer.** A gitdir or commondir spelled as a share is not
  followed (projfind-9761 review 9), so a process cannot make the board contact a host by creating a project on a
  folder whose .git names one, the contact #7331 refuses for the folder itself.
- **One string, no quote or backslash, lines joined by \n.** The Mac CLI has no JSON parser (bash 3.2, no jq), and
  reads it with one sed. Rejected: a second request with as=text, which doubles the round trips for every create.

- **The answer keeps `detected` for every caller, an agent's included.** Agents run as the person, in the folder,
  and can read its .git/config themselves; the board (piece 7) will want the fields, not the sentence. What it
  shows is made safe instead, in safeRemote (projfind-9761 review 8): no credentials, no ?query or #fragment,
  nothing after a space, so a folder's own config cannot put a token or a sentence into the note. Rejected:
  sending only the note, which would leave the board's door parsing prose.

## Weakest premise
That the note's words suit both a person reading a terminal and an agent. They are short, and say what to do.

## Tests
server.project-find-9761.test.js, piece 6: the note's words, empty folder, quote stripping, the Mac rule with a linux
control, and both CLIs end to end against the route.
