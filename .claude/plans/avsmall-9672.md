# kosmos#9672 slice 2: every rail picture in one request

## Measured (scratch-9672/timeline-*.json, throwaway board, 22 agents, 58 KB pictures, CDP latency 300 ms)
- main e8832e1c87: page 0.5 s; the first /api/status answers at 2.8 s, queued behind about 40 start-up reads; the 22
  avatars then go in waves over six HTTP/1.1 connections until 5.1 s. With the tunnel's 3.7 MB/s: 5.8 s, avatar phase
  the same 2.3 s, so round trips cost, not bytes. The page already fits pictures on upload; a smaller size is not the lever.

## Built
- engine/avatarbundle.js: plan(dir) stats every key's picture (the store's one lookup), etag from key, version, size;
  read(list) reads them, typed by bytes. Left out: over 512 KB, past 4 MB in all, not an image, a whole-second time.
- GET /api/avatars: `private, no-cache` plus etag; If-None-Match answers 304 before any picture is read.
- web/index.html: the page asks for it right after the fetch wrapper, before the start-up reads. avatarSrc(name, ver)
  returns a blob: URL from the bundle only at the version status reports, else the route address as before; every
  render site draws through it; pictures already drawn from the route are swapped when the bundle lands.
- Gate kept: status reports hasAvatar false for a name not tied to its pane, so no bundle picture is drawn for it.

## Result (same rig)
- cold load 5.2 s to 2.8 s (300 ms), 5.8 s to 3.3 s (with 3.7 MB/s); 0 single picture requests. Reload: one 304, 224 B.
- The rail now waits only on /api/status. Next slice: the first status poll ahead of the start-up reads.
