# projmine-11008: kosmos project list --mine (kosmos#11008)

## Goal
An agent lists only the projects it is a member of, from one command, on the Mac and Windows CLIs.

## Design
- Board: GET /api/projects/overview?mine=1. The caller is the agent its own token names (agentTokenCaller). A project
  is its when EVERY stored record with the id lists it (tokenOnlyOnProject), the rule task list --all (#9477) and
  token-only reads (#7057) use. The answer echoes mine: true and memberAs.
- Refused, never ignored (#8867): mine=1 with no agent token, the board token alone, an unknown token, or a key two
  agents share is 403; any mine value but 0 or 1 is 400.
- engine/projectview.js: renderMine (header names the filter and the agent; none is one sentence, exit 0) and
  mineProblem (an answer without mine: true is refused, so an older board's full list is never printed as yours).
- CLIs: --mine needs an agent token (refused before any request otherwise); any other word is usage, exit 2.

## Rejected
- Filtering in the CLI from the full list: the CLI cannot see stored duplicate records, and a person's shell has no
  caller identity. The board already owns this rule.
- task list --mine's any-record rule: it can list a project the agent's token alone could not read.
- Deduplicating rows by id in the mine arm: project list does not either; kept consistent.

## Tests
server.project-overview-4581.test.js, cli.project-show-4581.test.js, tools.windows-kosmos-cli-project-4581.test.js,
engine/projectview.test.js. Mutants: no filter, no every-record half, no mine check, no twins refusal, no key-only path.
