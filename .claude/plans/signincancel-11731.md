# signincancel-11731: a sign-in request ends when its caller is cancelled

Card: kosmos#11731 (filed while working #11726). Unclaimed when taken; claimed by renettilley, night shift 12-22.

## Problem

`SignInHttp.request` (android/app/src/main/java/io/kosmos/app/signin/SignInHttp.kt) is a blocking
`HttpURLConnection` call made inside `withContext(Dispatchers.IO)`. Cancelling the coroutine does not stop it: the
connection runs until it is answered or times out (15 s to connect, then the read timeout), and only then does the
coroutine see it was cancelled. The email step's review-door GET starts when the screen opens, so a person who leaves
the screen at once still leaves a request running, holding a socket, and resuming onto a screen that has gone. In unit
tests the same thing stranded Compose's main dispatcher (#11726, fixed on the test side).

## Call made

The card's suggestion: every `SignInHttp` call is a `suspend fun`, and `request` does its I/O on `Dispatchers.IO` with
a watcher coroutine (started UNDISPATCHED, so it is in place before anything is sent) that disconnects the connection
when the call is cancelled. A blocked write or read then fails at once (a connect does not; see below). `guarded` lets a
`CancellationException` through, and checks `ensureActive()` before mapping an I/O error to an answer, so a cancelled
call ends in the cancellation, never in "no answer" (-1) on a screen that has gone.

Rejected:
- `runInterruptible`: interrupting a thread does not unblock socket I/O on the JVM or on Android, so it alone would not
  stop a blocked read; it would only add an interrupt.
- A per-thread registry of open connections with a separate cancel helper at each call site: more moving parts than
  making the calls suspend, and every call site would have to remember to use it.

The screen's callers (`NativeSignInScreen`) are unchanged: they already call from a coroutine inside
`withContext(Dispatchers.IO)`. Keep it: the key and signing work in `start`, `verify` and `review` runs before
`request` moves to Dispatchers.IO, so it runs on the caller's dispatcher.

Only the watcher disconnects (round 3 review): on a finished call `stop.cancel()` runs the watcher's `finally` on
another thread, and a second `disconnect()` from the request thread at the same moment can throw inside the JVM's
HttpURLConnection. The watcher's call is wrapped in `runCatching`, since a throw from a child would fail the call and
turn a real answer into "no answer".

## What it covers, and what it does not

- A cancel while the call waits for the answer, or while it writes the body: the disconnect closes the socket and the
  blocked read or write fails at once.
- Not a cancel during the connect itself (or the DNS lookup before it). `disconnect()` has no socket to close yet, on the
  JVM's HttpURLConnection and on Android's OkHttp-backed one, so the connect runs on (up to its 15 s timeout). An
  `ensureActive()` right after `connect()` (round 2 review) ends a call cancelled by then before the request is
  written.
- Not a cancel that lands after that check and before the request is written. On the JVM's HttpURLConnection,
  `disconnect()` there leaves the connection unconnected, and the next stream call connects again and sends the
  request (round 5 review). Android's OkHttp-backed one cancels the call instead, read from its behaviour and not
  measured. The window is a few instructions wide and is not closed here.
  No test drives a cancel into the connect: holding a connect open needs a peer that never answers the handshake,
  which a unit test cannot make reliably.
- The disconnect runs in the watcher's `finally`, which is dispatched on Dispatchers.IO like any other work, so on a
  saturated IO pool it waits its turn. "At once" means as soon as a thread is free, not before.
- The test runs under Robolectric, which uses the JVM's HttpURLConnection, not Android's. On a phone,
  `HttpURLConnection.disconnect()` is OkHttp's, which cancels the call; that is read from its behaviour, not measured on
  a device here.

## Which calls are cancelled today

Only the two tied to the screen: the review-door check (`reviewDoor`, a `LaunchedEffect`) and the Allow poll (`me`).
Every POST (`start`, `verify`, `setupEmail`, `second`, `enrol`, `confirm`, `review`) runs in `SignInFlight`'s app-level
scope, built to outlive the screen, so leaving the screen does not cancel it (round 5 review). The change makes the two
screen-tied GETs end when their screen does; for the POSTs it changes nothing today.

## Weakest premise

That disconnecting a request that is already sent is harmless. For the two GETs that are cancelled today it only drops
an answer the gone screen would have discarded. If a future caller cancels a POST, the request may already have reached
Kosmos+ and been acted on; a fixed-length body still cannot be replayed.

## Checks

- `SignInHttpTest.aCancelledCallDisconnectsAtOnce`: a local server holds the request and never answers. The test cancels
  the call and asserts it ends within 5 s (without the fix it takes the 15 s timeout; 5 s leaves a slow CI runner room), as cancelled, with no answer, and that the server sees the connection close.
- Mutation: the same test with the watcher's disconnect removed must fail (it waits for the timeout). This computer has
  no Java, so both run on CI's android workflow, on throwaway probe branches with a push trigger (never merged).
- The existing SignInHttpTest cases run under runBlocking and must pass unchanged.
