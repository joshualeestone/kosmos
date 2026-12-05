# sitecheck-7890: -Promote reads the installer back through the site's address (kosmos#7890 item 1)

## Why
`-Promote` wrote setup.ps1 and its sidecar and read them back only through the bucket's own address
(dl.chaoskosmos.com). People fetch https://installkosmos.com/setup.ps1. "installer=published" should mean
they get the new bytes, so the read-back must go through the site too.

## Precondition (measured 12-04 22:1x CST)
- installkosmos.com/setup.ps1 and /setup.ps1.sha256 answer 307 to the bucket's names.
- .NET HttpClient (what the script uses) follows them: 200, final URL on the bucket, sha 605f413bab70... and
  9d7f40367210... (same as the bucket's own).

## Change
- `$SiteBase` = `-ServedBase` without its `/dist` (prod: https://installkosmos.com). Under a test -ServedBase
  (which must end in -KeyPrefix), it is that base, so a self-test reads the prefixed copy.
- `Get-Served`/`Assert-Served` take `-Site`. In the fake transport it behaves as the site does now
  (KOSMOS_PUBLISH_R2_FAKE_SITE_404 makes it 404).
- `-Promote`: after the bucket read-back, `Assert-Served setup.ps1 -Site` and its sidecar, BEFORE the
  `installer=published` outcome line. A miss refuses with the URL, status and sha; the existing AfterNote says
  prod points at the new version and to re-run -Promote.

## Call: refuse, not warn
A wrong or missing redirect means people do not get the installer that matches the app just promoted, which is
what #7883 exists to prevent. Rejected: a NOTICE and a published line anyway (it would make the outcome line lie).
Weakest premise: the site could lag behind a fresh write. Assert-Served already retries 6 times 5 s, and the
redirect points at a no-cache object, so lag beyond 25 s would be a real fault.

## Tests (tools/test-publish-r2-3725.sh)
- a promote reads both names back twice (bucket and site);
- a site 404 on setup.ps1 fails the promote with approval logged and no installer=published line;
- the same for the sidecar.
- Mutant: dropping the two -Site reads fails all three.
