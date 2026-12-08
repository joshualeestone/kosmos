# replyfiles-8046: the replying-to line above a message with files (kosmos#8046, slice C2 follow-up)

Found by Johnny (m8998) while building E1's file-row menu: the iPhone draws ReplyHeadLine above a FilesBubble row
(ChatView.swift, the attachment branch, kosmos#7083), and Android's MessageRow file branch drew none though it already
received head and headHidden. A gap from slice C2 part 1. Liu Kang (m9001): a small PR off android-shell-8046, opened
after Kano's bubble read (#10443) merges, on top of it.

## Finished means

1. A message with files that answers another shows the same line as any other reply above its words and cards: who
   and the first line of what it answers, after a bar; hidden (spoken only) when it sits right under its original.
2. A message with files that answers nothing shows no line.
3. Seen on the emulator, light, dark and 1.5x, with the checks counting their own wrong answers.

## Decisions

- The line is ReplyHeadLine itself, its own TalkBack stop just before the message, as on a message without files. The
  iPhone hides it from VoiceOver there and puts its words in the files bubble's label; Android's file rows have no one
  label (each card is its own stop), so the line speaking for itself is the one place the words are heard.
- No change to how heads are computed: MessageRow already received them for every row.

Weakest part: TalkBack not heard on a device; the words are read from the layout dump.

## Verified

- At d8ac88b776 (before the picker and #10443 merged): Gradle 865/0; run.sh CHECKS_WRONG 0, FATAL 0.
- At 5a4d4038ce (rebased onto 92c49856f6, plus review round 1's hidden-line check): Gradle 877/0; run.sh CHECKS_WRONG 0,
  FATAL 0, the APK built after the head was committed. Review loop: 2 rounds, converged.
