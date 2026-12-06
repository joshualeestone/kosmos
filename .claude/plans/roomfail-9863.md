# roomfail-9863: what a project room says when its reads fail, photographed on CI's hosted Mac

Card: kosmos#9863, gap 3. Stacked on cishots-7348 (the design-shots way of getting a picture without a simulator on a
fleet Mac). Gaps 1 and 2 are in main already (see the card).

## Finished looks like

The design-shots artifact also holds design-shot-9863-room-cannot-be-read-light.png and -dark.png: the sample room
with its posts still there and the line "We cannot read this room right now. What is shown may be behind." under
them. I read both pictures and write on the card whether the line reads right, or fix it.

## What changes

- ios/Kosmos/ProjectsView.swift (Debug only): KOSMOS_SAMPLE_ROOM_READFAIL=1 lets the sample room's first read land
  and fails every later one, marking the room as the real failed read does (roomFailed). No such sample existed, which
  is why the 12-04 look could not see the room's own wording.
- ios/KosmosUITests/DesignShotsUITests.swift: a third check, the room with the line and its posts.
- ios/tools/ui-sample.sh: DesignShotsUITests:3.

## Decided

- Two panes at the limit is NOT in this branch. It needs an iPad simulator at full width; CI's UI jobs run one iPhone
  simulator, and a second device in the job is a cost for other people's queue that one look does not justify.
  It stays written on the card as not seen.
- Weakest premise: the sample marks the room failed by the same set the real path uses, but skips the real path's
  other work on a failed read (the compare, the epoch check), so the picture shows the wording, not that a real
  failed read reaches it.

## Checked without a simulator

- The Swift test file type-checks; the room logic suite passes (1284 of 1284); the runner's guard tests and the
  iPhone routes guard pass.

## Not checked, and only CI can

- That the line, a row added under the last post, is on screen without help (the check pushes the room up once if
  it is not), and that it appears within 30 s of the room opening on the hosted Mac, and what the pictures look like.
