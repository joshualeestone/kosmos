# ownjob-10833: Describe it yourself asks for the job in one short box

Addresses #10833.

## Finished means

On Create a Single Agent, "Describe it yourself" shows one empty box, "The job", with an example placeholder,
instead of the full template. What the person types reaches the agent inside the whole own template (its working
rules included, #591), under "## The job", where the template's opening ("Your job is whatever they describe
below") points. "See the full instructions" opens the full editor with their words already in it, for anyone who
wants to change the rest. Nothing the agent gets today is lost.

## Decided

- **The engine composes, the form sends only the words** (create's new `job` option, roles.withJob), the way a team
  brief is layered in (#4557). Rejected: composing the whole text in the browser and sending it as `instructions`.
  That would work for the web, but every other client (the iPhone) would need its own copy of the template rules.
- **The words go in, nothing comes out.** The "Make this yours" section stays in the agent's text even though the
  short box made it moot for the person. Rejected: cutting it, because the ask was that nothing the agent gets is
  lost. Would change my mind: a ruling that the section is for the person only.
- **An empty job box sends nothing**, so the agent gets the template as an untouched editor always gave it, and asks
  what its job is. Rejected: requiring the box, since the Role field is already the required "say what it does".
- **The roles route says `own.job: true`**, so a client on an older board (which would silently drop `job`) can tell.
  The web form needs no check: the board serves it.
- **Opening the full editor without changing it still sends the job.** Instructions a person edited skip the
  messaging block the engine adds to an untouched template (create.js `wantInstructions === undefined`), so sending
  the unchanged composed text as `instructions` would lose it. Only an edit sends `instructions`, as the editor always
  did.
- **The full editor is one way.** Once opened, the full text is what travels; there is no "back to the short box"
  that would throw away edits made in it.

## Weakest part

The web form's ownWithJob is a second copy of roles.withJob (eight lines). A test pins the two equal on four inputs,
but it is a copy. The iPhone's create screen still opens on the full template; that is a separate change (it touches
iOS), filed as its own card.

## Tests

- engine/create.test.js: the words land under "## The job" with every template line and the rules once; a marker is
  neutralised; refusals (off own, beside instructions or a team brief, blank, not a string, too long) make nothing;
  the web copy equals the engine's and the form sends `job` only from the short box.
- web.create-role-reset-1786.test.js: a role change clears the job box and the full-editor choice; a same-role return
  keeps both.
- server.test.js: the roles route serves `own.job: true`.
