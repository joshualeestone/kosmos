# fwdcount-10225: the day view says a forwarded message counts as the person's

Builds on outsidechan-10225 (pull request #10239). The rest of kosmos#10225, from a third report (my words): an agent
gets its person's outside chats through a script that forwards them, and answers in those chats. The day view counted
every forwarded line as written by the person and none from the agent.

## The call

One line under the conversation count, shown only where the count could mislead (they wrote, and the agent either
answers elsewhere or answered none here): a forwarded message counts as theirs, and Kosmos cannot tell it from a typed one.

## Rejected

- Labelling a forwarded message by its source. Kosmos does not know the source: the row arrives on the person's side
  like any other. A script can already mark its lines (POST /thread automatic: true, kosmos#8864) and the day view
  then leaves them out; no CLI verb offers that mark, and I do not know how the reporting install's script sends.
- Leaving forwarded lines out by guess (many lines, no answers). That would hide a person who really was ignored.

## Weakest premise

That words fix it. The count is still wrong for that install; the line only stops it reading as the person ignored.

## What would change my mind

Knowing how such scripts send. If they use one route, a verb that sets the mark is the real fix and this line stays as
the fallback.
