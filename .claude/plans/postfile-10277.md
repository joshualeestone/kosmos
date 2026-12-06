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
  project with an id (no id, no room). Words: one file, from this project's folder or directly in the agent's
  Files folder, up to 100 MB, which is what `engine/replyfile.js` takes for a room post (another of the agent's
  projects is refused there). It opens with "If Kosmos started you": a file needs the agent's own token, which an
  adopted agent does not have (review 1; the reply's sentence in `engine/dmfiles.js` carries the same condition).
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

- How an existing agent gets the line: the board rewrites a project block that is already there when it starts, with
  no notice to the agent, so a running agent reads the line at its next start.
- On Windows a path starting with `~` is refused for a room post as for a reply; the reply's paragraph warns about it
  and this line does not (review 1, nit). The refusal is plain.
- The line teaches `post --file <path> <id>`; the command's own refusals teach `post <id> --file <path>`. Both work.

## Weakest premise

That the missing sentence is the whole cause. An agent may also prefer the folder because a post takes one file at a
time. If agents still do not attach after this ships, that is the next thing to look at.

## Validation

- `engine/projects.test.js`: 169 tests, 168 pass, 0 fail, 1 skipped.

Review 1 (blind): 0 blocker, 1 major, 2 minor, 4 nit. Major: the line was written for adopted agents, who cannot
attach (no agent token). The line now opens with the same condition as the reply's sentence. Minors: "directly in
your Files folder" (a subfolder is refused), and the test now holds "one file" and the command text.

Review 2 (blind, the whole branch): 0 blocker, 0 major, 0 minor, 2 nit. Converged. Both nits left as they are: the
test does not pin the phrase "instead of only saying where it is" or the one-line guard on the id (the post line
above has the same), and the line states the folder rule at the level the reply sentence does (each refusal says why).
