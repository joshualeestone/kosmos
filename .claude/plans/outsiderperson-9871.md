# outsiderperson-9871 (kosmos#9871)

## Problem
Feedback 12-04: an agent @-named a person outside Kosmos in a project room for two weeks; nobody could receive it and
nothing told the agent. Its task looked like an agent that had not answered.

## Measured on main 3c6149d3f1
- Header form (`Leo -> Marla:`): #8566 sentence. `@agent-off-project`: #8270 sentence. `@Marla`: nothing. Bare `Marla,`: nothing (by design).
- `task add --who Marla`: "that agent is not on this project, so the task cannot be given to it", no next step.

## Change
1. engine/messages.js unmatchedNote: @-names of no member get the #8566 sentence (same filters; skip e-mail, @scope/pkg,
   code spans, all/everyone). The sentence adds that no room reaches someone outside Kosmos, naming task hold --for-you.
2. server.js withAddMemberHint: a name that is no agent this board runs gets notAnAgentRefusal (not an agent here; keep it
   with an agent; task hold <project> <n> --for-you). An agent the board runs keeps #8501's --add-member step.
3. engine/agentnudge.js: the --for-you clause also covers a task that waits on someone outside Kosmos.

## Tests
engine/messages.outsider-9871.test.js, server.task-person-9871.test.js (each fails against a mutant removing its branch);
updated expectations in messages.unmatched-8566 and messages.mention-4642 (@notanagent and @cream now get the
no-member sentence, never the off-project one, as #8566 did for headers); agentnudge-foryou-9810 wording.
