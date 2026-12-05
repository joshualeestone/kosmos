# workers-8909: script in the board page cannot hand the board's cookie to another port on this computer

**Posture:** production

## Finished looks like
1. In the Windows window, with a WebView2 Runtime that has ICoreWebView2_22, the three loopback request filters (127.0.0.1, localhost, [::1]) cover requests from shared and service workers as well as documents; an older Runtime keeps the document-only filters it always had, and a filter that cannot be added still closes the window.
2. Every response the board makes on this computer is sent `content-security-policy: connect-src 'self'` (a route with its own stricter policy keeps it), so neither the page nor a same-origin frame or popup it opens can open a WebSocket (or fetch, EventSource, beacon) to another port here; only the board page, when it came through the Kosmos+ tunnel, is sent without it (no-store), so the other-computers read keeps working there.
3. A window left with only the document filters says so on the debugger stream, with the reason.
4. Kosmos.exe is rebuilt and signed from the committed source, and verify-launcher.ps1 reproduces it.

## Measured (with #6916's rig, the Windows box)
Two routes still carried the cookie after #6916: a SharedWorker's own requests (WebResourceRequested covers documents only unless the request-source kinds are widened, ICoreWebView2_22), and a WebSocket to 127.0.0.1:<other port> (WebResourceRequested never sees a WebSocket handshake).

## Shape (decided)
- Workers: ICoreWebView2_22 declared whole (122 methods after IUnknown, generated from WebView2.h's vtable, in the #1118 registry), AddWebResourceRequestedFilterWithRequestSourceKinds with all sources (-1). Used only when QueryInterface succeeds and the first call returns S_OK; otherwise the old filters. Never both.
- WebSockets: from the board side, a Content-Security-Policy connect-src 'self', set first in the request handler (setBoardConnectPolicy) on every request that did not come through a forwarder (cameThroughForwarder, the one reading #6595 uses). Review 2 moved it there from GET / alone: a same-origin frame of any other response (the manifest, a JSON route) was a document without the policy. writeHead's own headers win over setHeader, so the file and download routes keep "default-src 'none'; sandbox".
Rejected: blocking WebSockets through the DevTools protocol (Network.setBlockedURLs, review 1): Chromium's WebSocket connect path never consults the blocked list, the list does not reach worker targets, and a Connect-mode window could hang waiting on it. Rejected: a blanket policy including forwarded pages (it would block oaReadOne, the page's one cross-origin read, which runs only over https at the Kosmos+ address).

Weakest part: the Mac app and a plain browser are only partly covered by this change; tracked as #10049 (detail held privately). The live rig is parked (Splinter's ruling (b), 12-05): it reruns only once a release carrying #10011 is installed on this box and its task check passed.

## Tests
- server.board-page-connect-8909.test.js (2): GET / and HEAD / on both sendPage paths, the manifest, sw.js, /api/health, /api/status and a 404 carry the policy; the diagnostics download keeps its own; four forwarded shapes (including an empty x-forwarded-for) carry none on / and sw.js; the premise that the only absolute fetch is the https-only other-computers read. Test 1 fails on the round-1 code (policy on GET / only), with a route's own policy overwritten, and with the policy sent to forwarded requests too.
- tools.win-launcher-workers-8909.test.js (2): the interface's 122 slots in order with the filter at index 120; the filter setup's order, the fallback note, and its place inside the try that closes the window.
- Review 3: web/sw.js puts the policy back on anything it serves from its cache on an http page (Cache Storage is writable by page script, so a forged '/' could otherwise be served while the board is down); Node's own 400/408/431 (clientError) carry it. web.sw-connect-8909.test.js (4: four http hosts, the manifest, the https control, the live answer untouched; 2 fail on the old worker) and a raw-socket test (431 and 400; fails without the handler).
- Review 4-5: clientError like Node's own (never into a reply under way, always destroyed; 413/408/431/400), Node's 417 answered with the policy, the service worker's policy added as a SEPARATE policy (a forged loose one cannot loosen it), an opaque cached copy refused. The guard is tested by calling the handler directly.
- Review 6: the policy is on EVERY reply, forwarded or not, and lifted only for a forwarded page (liftConnectPolicyIfForwarded; review 7 dropped /sw.js, whose worker leaves other origins alone), no-store: a forwarding header is one page script can send itself, so a cacheable reply (the manifest, an icon) fetched with one could otherwise sit in the HTTP cache without the policy and be opened later as a document.
- Left as stated: the worker filters are proven by source and the #1118 registry only, not live, until the rig runs. A reverse proxy that adds no forwarding header, over https (Tailscale serve, Caddy), gets the policy on the page, which blocks the other-computers read there; and its cached copies get the service worker's policy only on http.
- ICoreWebView2_22 added to the #1118 registry (tools.win-launcher-native.test.js), which checks every slot by name against the header.
- 128 launcher and #8909 tests, server.test.js (371), and the header-sensitive server tests (368, none failing) pass.
