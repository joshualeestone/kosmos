# keepkey-9767: the board names the asking browser's key on Remove everywhere (kosmos#9767, step 3)

## Why
Remove everywhere (kosmos#9731) takes a device off every computer of the account. The board refuses to remove the
browser that is asking, but it can only check this computer's lists. Another computer may record the removed device id
on the asking browser's own key, and would delete that key and end the asker's way in there. kosmos-relay farkey-9767
(merged, live on the coordinator since 12-03) fixed the far side: the tunnel takes
`devices remove --everywhere --keep-key <k1. id>`, the coordinator stores it, and each far computer keeps that key
and takes only the removed id off it. The tunnel lists the capability `remove-keep-key`. This branch makes the board
pass the flag.

## What changes
- `server.js` `removeKeepKey(req, everywhere)`: the key to keep, or null. Not null only when the request is a
  forwarded everywhere Remove (`isRemoteRequest`), the board has no reverse proxy of the person's own in front of it
  (`AGENT_WORKFORCE_ALLOWED_HOSTS` empty), the gate's `x-kosmos-session-key` is exactly one `k1.` id (`k1.` and 32
  base64url characters, as `devkey.rs` makes it; the one regex is `remote.KEEP_KEY`), and
  `remote.connectorCapabilities()` lists `remove-keep-key`.
- `engine/remote.js` `deviceRemove(id, { everywhere, keepKey })`: checks the shape again and appends
  `--keep-key <id>`. A tunnel that refuses the flag (clap, exit 2, nothing done) is asked once more without it.

## Decisions
- Lacking the key never refuses the removal. Before this change no removal carried it, so leaving it out is the old
  behaviour, and the own-device refusals above it are unchanged.
- The capability is read where the header is read (server.js), through the same `connectorCapabilities()` the
  step-up gate uses: it counts only what the running tunnel process lists, so an updated binary on disk under an old
  process does not get the flag. The engine checks shape only, so it stays testable with the fake tunnel.
- The retry without the flag is still `--everywhere`. It is never the local-only retry; the existing refusals of
  `--everywhere` and `--coordinator` apply to the second answer as they did to the first.
- The header is trusted only from Kosmos+, which writes it over any visitor's copy (kosmos#7285). `isRemoteRequest`
  is true for any forwarding header, so on a board behind the person's own reverse proxy a visitor could write the
  header, and here (unlike the own-device guard, where a header can only refuse) a key named is a key kept. So such a
  board names no key, as `remoteAllowCheck` refuses it (review round 1). A wrong key kept would leave one key on far
  computers; it cannot widen what is removed.
- A tunnel whose capabilities are not known yet (just started, or one from an earlier board being ended) is treated
  as one without the flag: the removal goes out without the key, and this computer's log says so. Accepted: taking a
  lost phone off comes before keeping the asker's key on another computer, and the window is seconds (review round 1).

## Not in this branch
- The run on two real computers (after 0.8.44 serves, which carries the tunnel half).
- Any page change: nothing the person sees differs.

## Tests
- `server.cloudowndevice-7285.test.js`: what the route hands the engine for each header shape, a local request, a
  plain Remove, and a tunnel without the capability.
- `engine/remote.test.js`: the flag in argv for one k1. id only; the one retry; no local-only fallback.
- `server.remoteallow-proxy-9667.test.js`: a board behind the person's own reverse proxy names no key, and does not
  read the tunnel's capabilities to decide that.
- Both log lines (a key left out for lack of the capability, and the retry after a refused flag) are pinned, each
  with a control and a check that the key is not in the line.
- Not covered, read as correct in review round 4: an exit that is not clap's refusal is not retried, and the busy
  check between the two asks.
