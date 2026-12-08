# elsewhere-9852: say which computer in the "do it at the computer" refusal (kosmos#9852)

Mona Lisa, 12-08 (comment 7522268419 on #9852): "Do it at the computer this window shows" is hard to read; a person
does not think of a window as showing a computer. Her suggestion, taken: "Do it on the computer Kosmos runs on (the
one this window opened)." The sentence is REMOTE_STEP_UP_ELSEWHERE in server.js, shown to a laptop window on a route
that still needs a recent sign-in (after #10499: resetting the second step, signing this computer in or setting it up,
company start, forget, company enrolment, own-allow, own-confirm, Download my Kosmos).

## Change
server.js: the one sentence, and its comment. server.stepuphere-8728.test.js: the one assertion that pins it.
No other test, page or doc names the old words (searched: "this window shows", "already lets in", "sign-in from the
last few minutes"; the web/index.html hits are unrelated comments).

## Measured
server.stepuphere-8728, web.stepupreturn-8728, web.api-routes-3957: 51/51.
