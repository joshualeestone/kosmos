# androidheld-11317: the Android room says nothing about a post held for an agent, unless it never reaches them

## Why

kosmos#11317, the Android half of #10858, as reworked on 2026-12-18 under Josh's #11466 ruling (07:41 CST: "If a message
has to wait that's fine but the user never needs to know that") and Splinter's 07:52 call for rooms: a held agent counts as
placed. So "<agent> has not got it yet; Kosmos passes it on as soon as it can." and its "has it now" follow-up are not
shown at all. Only "This did not reach <agent> within a day." stays, because that is a failure. Liu Kang m10966 routed
the rework here; PigeonPete does the iPhone and the board.

Before this branch, Android showed the Mac's `delivery.ambiguousNote` under the box. For a held post the Mac writes the hold
into that note (server.js, #10782: "Posted. Eli has not got it yet: Kosmos passes it on ..."), so Android said it and never
took it back. That is the line the ruling removes.

## What changes (android/ only)

1. `Rooms.postResult`: as the board does, a note the page says under the post itself (`noteIsHeld`) is not said, and the
   page's own wording (`pageNote`) is preferred. So the hold is never said; another note (an @-word naming two agents) is.
2. A post row keeps `given`, `waiting` and `missed`. `Rooms.heldSay` makes a quiet follower for a post held for an agent;
   `Rooms.heldStep` reads each room read: reaching `given` (or leaving the record) says nothing; reaching `missed` says
   "Posted, not to everyone. This did not reach X within a day." (the board's pjHeldSayNext words), followed by the
   post's own note if it had one, as the board keeps it. Agents already said stay in the line when another one is
   missed later.
3. `RoomsPoller` follows one held post per room. A newer line (another post, a refusal) is never replaced; an empty box (the
   person typed over the note) is not a newer line. Another computer forgets it.
4. The did-not-reach line stays while the person types (other lines still go), so starting the next message does not hide
   a failure. `Box.stays` marks it.
5. `RoomScreen` draws that line as a polite live region, so TalkBack says it when it comes.
6. Under the person's own post whose `missed` is not empty, on every read: "This did not reach X within a day. Post it
   again if it still matters." (the board's pjWaitingTag words), and TalkBack hears it with the post. This is the
   lasting record: the line under the box needs the app to follow the post for the whole day, so it is lost on a
   restart or a newer post, while this one is read from the room each time.

## Decided

- The "Posted, not to everyone." lead stays on the failure line: the board's own follow-up line has it, and the post did
  not reach everyone.
- Names keep the order of the Mac's answer, as the board does.
- The new `Row` fields sit apart from the ones PR #11215 adds, so the two merge with no conflict.

## Not done

- A post held and then deleted on the board keeps its follower until the next post. The Android room has no delete.
- Only the newest held post in a room is followed under the box, as on the board; an older one still says it under the
  post itself (item 6).
- The rest of the post's receipt ("could not be reached", "may have it") is not said at post time, as before this branch;
  the failure line does not add it either.

## Weakest part

An agent held because its screen waits for the person's answer (personhold) also goes quiet. The Mac tells the person that
separately (tellPersonHeld), and Splinter's call names every held agent, so Android follows it. Not seen yet on a device
for the reworked branch: the earlier emulator look (2026-12-16) was of the old lines.

## Done when

- A held post says nothing when posted or when it reaches them; one never delivered says it did not reach them within a day.
- Each test fails with its rule removed.
- The whole Android suite passes.
