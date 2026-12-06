# kosmos#10277: an agent's instructions say a room post can carry a file

## Finished looks like

Every project an agent is on, in the "Your projects" part of its instructions, has one line right under "Post to the
room" that says a file can be attached to a post, with the command for that project and what is accepted. An agent
asked to hand a file to a room has the form in front of it.

## Measured on main (fb9d4be34e) before building

- `kosmos post --file <path>` exists (#9242) and is in the command's usage line (`install/kosmos`).
- `engine/projects.js` `blockBody` writes the post line for each project and no line about a file. The only `--file`
  an agent's instructions name is a direct reply's. So the report is right about the cause.

## The change

- `engine/projects.js`: `projectPostFileLine(cliShown, id)`, added under the post line in `blockBody`, only for a
  project with an id (no id, no room). Words: one file, from this project's folder or the agent's Files folder, up to
  100 MB, which is what `engine/replyfile.js` takes for a room post (another of the agent's projects is refused there).
- `engine/projects.test.js`: the line is there, directly under the post line, with the project's own id in the form;
  a project with no id has none.

## Rejected

- **Adding it to the one-line notes typed into an agent when it joins or is listed** (`membershipLine`). Those are
  read once and pinned by tests to end at the post command; the instructions are what an agent reads again.
- **Putting `--file` inside the post line itself.** That line already carries the addressing rule; a second idea in
  it is the one that gets skimmed.
- **A rule in the fixed doctrine instead.** The doctrine cannot name the project's id, and the per-project line can.

## Known and left

- "An agent asked to hand a file to a room uses it" is not measured here: that needs a real agent on a release that
  carries the line. An existing agent gets the line when its block is next rewritten.

## Weakest premise

That the missing sentence is the whole cause. An agent may also prefer the folder because a post takes one file at a
time. If agents still do not attach after this ships, that is the next thing to look at.

## Validation

- `engine/projects.test.js`: 169 tests, 168 pass, 0 fail, 1 skipped.
