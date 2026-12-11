# plainports-10049: the plain-browser half of kosmos#10049

Card: kosmos#10049 (the Mac app half shipped in PR #10113). Detail held privately (kosmos-relay #917).

## Finished looks like

Markup in a board page opened on this computer in a plain browser cannot make the browser load anything from another
port on this computer over plain http: no image, media, font, frame, object, script or style, and no form post. Every such
load is refused by the page's own policy, which the board sends on every response made on this computer (where it
already sends connect-src 'self'), and which the service worker puts back on a page served from its cache. The page's
own loads (its icons, avatars, previews through /api/, embedded data: and blob: pictures, inline script and style)
all still work, and so does everything over https (the Kosmos+ address and the other-computers read).

## Built

- One policy string, BOARD_CONNECT_POLICY, in server.js and the same string in web/sw.js (a test holds them equal):
  default-src 'self' data: blob: https:; connect-src 'self'; img-src 'self' data: blob: https:; media-src 'self'
  data: blob: https:; font-src 'self' data: https:; frame-src 'self' https:; object-src 'none'; script-src 'self'
  'unsafe-inline' 'unsafe-eval' blob: https:; style-src 'self' 'unsafe-inline' data: blob: https:; form-action
  'self' https:
- default-src holds a prefetch and the manifest.
- script-src and style-src keep 'unsafe-inline' and 'unsafe-eval': the page is one file of inline script and style,
  and this card is about where loads go, not about inline script.
- Tests: the existing #8909 tests read the new string; a test that the server's and the worker's strings are equal;
  a test that each directive above is present and no directive allows anything else; a browser check
  (docs/browser-checks/render-pageports-10049.js) on a real board in Chromium and WebKit.

## Audit (web/index.html, web/sw.js, origin/main)

Plain-http pictures are refused now, but none is lost: the page never makes a picture from what an agent writes
(no markdown images); every picture it builds comes from its own paths, blob or data (read 12-06).
The page loads only its own paths (/icons, /api/...: avatars, link-preview pictures through the board), data: images,
and inline script and style. No iframe, no external script or font. Forms post to /_kosmos/ paths.

## Not built, and why

- A top-level navigation (a clicked link, or script setting location) to another local port is not a load the page's
  policy can refuse (navigate-to never shipped). A clicked link is the person's own choice to their own app (the
  ruling on the card). Script already running in the page CAN navigate there (window.open, location), and the
  navigation carries the cookie: the other ports on 127.0.0.1 are the same site, so SameSite=Strict does not stop it.
  Injected markup can navigate there too with no click: a meta refresh (<meta http-equiv="refresh">) acts when it is
  inserted, and no page policy can refuse it. So this change closes injected markup that LOADS (an image, a <link>, a
  form post, an object), not a navigation, and not script that is already running;
  #8909 plus #10049 do not close the script case, and no page policy can.
- https to another port on this computer is still allowed (CSP cannot name hosts to exclude while allowing https:
  generally). A loopback service on https is rare; stated, not fixed.
- Another NAME that resolves to this computer is not a loopback address; the cookie is tied to the host it was set
  for, so such a load does not carry it.

- Not measured: a Chromium speculation-rules prefetch (an inline script of type speculationrules); markup added
  through innerHTML never runs a script element, so injected markup cannot add one.

- The page served through the Kosmos+ tunnel carries none of this policy: liftConnectPolicyIfForwarded drops the
  whole page policy there, as it already did for #8909's connect-src, so the other-computers read keeps working.

## Weakest premise

That a browser applies default-src to every load type it has no named directive for, in the versions people use.
In the browser check a prefetch, which only that fallback governs, reaches the other port without the policy and
not with it, in Chromium; WebKit makes no prefetch here, so it shows nothing either way. The
other HTML the server sends (file previews, downloads) sends its own stricter policy, which wins.
