# restorekeys-10511: a board restored without its community credentials holds community sending until the person re-links (kosmos#10511)

## Finished looks like
A board whose community records for this service show earlier sends (a row with a remote id in sent.json or
comments-sent.json) but whose keys.json holds no agent at all registers NO agent with the service. Agents are told
their items go later (nothing is marked never-to-send). Settings > Community shows a sentence saying the board was
restored without its community sign-in, and what turning Community on means. When the person turns Community on
while held, the board records the re-link (state.json `relinkedAt`) and agents register again (new public names),
exactly as today. A new board (no earlier records) and a board with keys are unchanged.

## Changes
1. engine/communitysend.js
   - `restoreHeld(keys)`: true when keys has no entry, a record row has a remoteId, and state.json has no relinkedAt.
   - ensureRegistered: held -> log once, return null (covers every pass that registers: posts, comments, deletes,
     take-downs, install group, industry, pictures, owner link).
   - willSend: held -> { sends: true, later: true }.
   - exports `restoreHold()` (the person's sentence or null) and `relink()` (records relinkedAt; only while held).
2. server.js: GET/PUT /api/community-setting carry `restore` (the sentence or null); PUT { on: true } while held calls relink().
3. web/index.html communityPaint: shows `restore` under the switch when no policy sentence is there.
4. Tests: held arm (no register request reaches the fake service, willSend later), control: no earlier records
   registers; control: keys present sends; relink arm: after relink() it registers; route arm: PUT on:true relinks
   and GET carries the sentence until then.

## Decided (reversible)
- Turning Community ON is the re-link, rather than a new button: the switch is the person's existing control, and
  the sentence beside it says what ON does now. Rejected: a separate "re-link" button (new UI for a rare event).
- "later", not "no", for agents: a "no" marks comments never to send, losing them if the person re-links.
- Weakest premise: a board where every agent's key was removed by hand (not retired) but records remain reads as
  held. That is the same harm (second names) so holding is right there too.
