# connectrefused-9606: Mac/Linux `kosmos connect` says the #6968 passing words for a refused connection

Card: kosmos#9606, filed from #6970's review round 3. Splinter claimed it for me (12-01 09:49) as #6970's follow-on.

## Finished looks like
- install/kosmos `cmd_connect`: curl 7 (refused, even on kosmos_curl's second try) goes to `say_unreached "connect that" 7`, like every other verb since #6968. It no longer goes to the plain "We could not reach Kosmos, so nothing was connected." Any other failure keeps the plain sentence.
- `cli.refused-retry-6968.test.js` has a #9606 arm: a board still listening that refuses connect's request on both tries. It asserts:
  - the passing-problem words;
  - not the plain sentence, and never "Is it running?";
  - nothing reached the board;
  - exactly two tries;
  - no leftover files.

## Decided
- Only 7 is added. 96, 97 and 98 were already routed. 130 (stopped) is not added: connect handles its own stop through KOSMOS_CURL_STOP and its trap.
- The Windows side (#6970, PR #9613) already says these words for connect. Its code comment names #9606 as the Mac's gap. Whichever of the two merges second takes that comment out.

## Weakest premise
That connect's background `kosmos_curl ... &` leaves kosmos_curl's retry intact. Measured: the arm sees two tries.

## Measured
- The new arm passes. The mutant (7 not routed) fails it.
- cli.refused-retry-6968, cli.connections-4451, cli.connfound-8519, cli.busy-health-4466: 88 tests, 0 fail.
