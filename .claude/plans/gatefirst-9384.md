# gatefirst-9384: the promote gate sends a lost first message once more (kosmos#9384)

## Finished looks like
The promote gate's Claude (and OpenAI) arm no longer reads "cannot tell" when the board recorded the first message as
placed and it never reached the agent; it sends it once more, passes on an answer to that, and says so as a WARNING
naming kosmos#9398. Every other outcome is unchanged.

## Measured (card comment 7258080916)
55 gate first messages kept on Mortals: 42 answered, 6 took the prompt and did not answer (11-22, another failure),
6 recorded placed and never taken (no UserPromptSubmit, no transcript), at the same timing as the passes.

## Change
- tools/staging-agent-online-check.sh: delivery_state() reads the POST's delivery verdict; first_reply prints it and,
  RESEND_SECS (KOSMOS_AGENT_RESEND_AFTER, default 60) after a PLACED send with no answer, sends once more inside the
  same REPLY_SECS. Never after unconfirmed (a second copy could join text in the box), held or could_not.
- Each poll reads the thread first and only then considers the second send, so an answer to the first message is
  never mistaken for an answer to the second (review 2). The WARNING prints only when the second send was itself placed.
- tools/test-staging-agent-online-check.sh: mock arms afterresend / unconfirmed / resendfail / resendheld and seven
  cases, including the control that the same loss without a resend stays cannot-tell. run_case sets a 2 s resend and
  a 3 s wait before each case's own values, so cases can widen the wait (the two that must see the second answer use 8).
- Not tested: "at most one second send". The guard is one variable set before the POST and never empty again; run_case
  has no way to count sends, and adding one was judged not worth the fixture change.
- Not tested: the read-before-resend order. An answer that first appears on the same poll as the second send is hard to
  arrange with whole-second clocks; the order is one place in the loop, read in review rounds 3 and 4.

## Rejected
- A longer timeout: the prompt never arrives, so waiting does not help.
- Retyping in the board: needs its own duplicate analysis; kosmos#9398.

## Weakest premise
That the six losses share one cause; every measured symptom matches, but no screen was captured.
