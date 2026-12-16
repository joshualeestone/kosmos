# iPhone Tasks: the decision row's button says the board's word for the reason (#11284)

The button under a Needs Your Decision row always read "Answer", also when the agent was stuck and had asked nothing.

- Change: `Tasks.decisionAct` gives "Answer" for a question (held or not) and "Open" for every other reason, and the row's
  button, spoken label and VoiceOver action use it. The button still does what it did: it opens the first waiting agent's chat.
- VoiceOver hears the word with the agent's name ("Open Eli"), as the room's notice says it: a bare "Open" beside a row that
  opens the task would read as the same act (review round 1).
- The word follows the first agent waiting, because that is the chat the button opens.
- Test: the Tasks logic tests compare the word with the board's own PJ_NEEDS_WHY in web/index.html for every reason.
- Rejected: reading the word from `Board.needsWhy` (BoardRoom.swift). The Tasks logic tests do not compile that file.
- Not changed: the questions with no task (askRow), which are always questions, so "Answer" is right there.
- Compiled and tested on CI only: no Xcode compile on the fleet Mac while Josh uses Kosmos.
