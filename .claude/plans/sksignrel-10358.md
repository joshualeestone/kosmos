# sksignrel-10358: the service key signer refuses a release key and a far-future date

Follow-up to #10370 (kosmos#10358), from Angel's second read of it.

## Change
- tools/lib/service-keys-sign.js: a shipped release key as the signing key is refused (exit 2), as release-keys-sign.js does; a shipped release key listed as a service key is refused (exit 1); --issued after tomorrow (UTC) is refused; the default date and the bound read one clock (today()).
- tools.service-keys-sign-10358.test.js: tests for each, through the KEYS seam and through the shipped list, with controls.

## Status
Built, 4 review rounds converged, pre-PR run passed. This plan file was added after the review for the PR hook; it carries no code.
