# pkgsig-9702: verify-served checks the pkg's signer from its certificates and signature

Card: kosmos#9702 (from the #9700 sweep). Branch: pkgsig-9702 (from origin/main).

## The problem

`tools/verify-served.sh` runs after every cut and decides "the served pkg is signed by our Developer ID
Installer". It read that from `pkgutil --check-signature`'s printed wording; it should read the signer.

## The call

A new `tools/lib/pkg-signer.sh` defines `kosmos_pkg_signer_check <pkg> <team id>`, and verify-served calls it
(the copy beside verify-served first: the check's logic comes with the checker, while the team id is read from
the release being verified). A header that is not xar's 28 bytes is refused as such. A refusal prints "NOT accepted: <the step that failed>", so a check that could
not run is never worded as a verdict about the signer.
We now verify the certificates and the CMS signature ourselves. It checks, in order, and names the first step
that failed:
1. `pkgutil --check-signature` exits 0. Only the exit code is read.
2. `xar --dump-toc` gives the table of contents. It has exactly one `<signature>` block and exactly one
   `<x-signature>`. The signature carries exactly three certificates: leaf, intermediate, root. The x-signature
   carries the same leaf, byte for byte. The file is parsed as one string, so its line breaks do not matter.
3. The leaf's subject has exactly one OU, and it is the team in `tools/lib/signing-identity.sh`.
4. The leaf carries Apple's Developer ID Installer extension (1.2.840.113635.100.6.1.14), and the intermediate
   the Developer ID CA extension (1.2.840.113635.100.6.2.6), each matched as its own line of openssl's text.
5. The root is Apple Root CA, pinned by SHA-256.
6. `openssl verify` chains leaf to root through the intermediate at the leaf's own start time, trusting only
   that root (`-trusted`; `-CAfile` would also trust the machine's store under OpenSSL 3 and later).
7. The pkg's checksum, read from its heap (where the xar header says the heap starts, at the offsets the table
   of contents gives; the header must be xar's 28 bytes), is the sha1 or sha256 of the compressed table of contents. The x-signature's CMS blob
   verifies over that checksum, and its one signer is the leaf of steps 2 to 6, byte for byte. This is what ties
   the certificate checks to the signature itself. Sizes are bounded (checksum 20 or 32 bytes, CMS blob at most
   64 KiB, compressed table of contents at most 1 MiB), so the byte-at-a-time reads take a second or two at
   worst.

Steps 3 to 5 are the shape of Apple's own Developer ID requirement (anchor apple generic, the CA field on
certificate 1, the installer field and OU on the leaf).

Tools: pkgutil, xar, dd, od and /usr/bin/openssl (LibreSSL 3.3.6, including `cms -verify -signer` and
`verify -trusted`) are on macOS, and on Mortals. The tests pass under LibreSSL 3.3.6 and OpenSSL 4.1. The card's
weakest premise (no new tools) holds. The start date is converted to epoch in awk, not `date -j`.

Rejected:
- **`security verify-cert`**, because it answers from the machine's keychain trust, which a test cannot pin.
- **Reading the fingerprint pkgutil prints**, because that is wording again.
- **Checking only the leaf's OU**, because a chain under another root can carry any OU.

## Tests

`tools/test-pkg-signer-9702.sh` is hermetic. pkgutil and xar are stand-ins on PATH, and openssl is the
machine's own. The served Kosmos.pkg's certificates are in `test-support/pkg-signer-9702/served-toc.xml`, and
its first 14,414 bytes (header, compressed table of contents, checksum and signature blobs) in
`served-head.b64`; all of it is public. Arms:
- **The served certificates and signature pass**, and the line names the team; so does the served table of
  contents on one line.
- **Refusals**, one per check: pkgutil non-zero; an unreadable table of contents; another team; a leaf with
  two OUs; a chain under a root that is not Apple's; a leaf without the installer extension; an intermediate
  without the CA extension; a leaf the intermediate did not issue; two or four certificates; an x-signature
  naming another leaf, an empty one, none, or two; two signature blocks; an empty team; a root in the machine's
  trust store in place of Apple Root CA; a CMS blob by another key; a CMS blob that does not verify over the
  checksum; a checksum that is not the table of contents' hash; a sha256 checksum (checked as sha256: it reaches
  the signer step); a pkg that is not xar; a pkg cut short; no checksum location; two checksum blocks; a CMS
  size over the bound.
- **Controls:** the test chain carries our installer's name, so only its root can refuse it; the two-OU leaf
  really has two OUs; a pkg rebuilt from the served blobs passes; the other key's CMS blob verifies over the
  checksum; the trust-store chain verifies against that store, reached the same way (SSL_CERT_DIR). LibreSSL does not read
  SSL_CERT_DIR, so there the trust-store arm prints that it is not armed; under OpenSSL 3 and later it is armed, and
  switching the library from `-trusted` to `-CAfile` turns it red (measured under OpenSSL 4.1).

`tools/test-pkg-channel-8167.sh` runs verify-served's pkg block. Its pkgutil stub used to print our name;
pkgutil now exits 0, xar hands over the served table of contents, and a `dd` stand-in reads the served pkg's
first bytes in place of the test's placeholder pkg text. Two arms were added: a signature that does not verify
reds, and the control passes and names the team.

**Mutations, each measured red on its own arm:** every check in the library except the two below, plus
verify-served ignoring the result.

Measured on the way: a repeated key in an openssl config keeps only the last value (numbered keys keep both);
a test root named like Apple's collides with the real one in OpenSSL's default store, so the trust-store arm's
root has a name of its own.

## Not covered

- **Weakest premise:** the table of contents comes from `xar --dump-toc`, which rewrites it from its own parse;
  the parser here does not understand XML comments or CDATA, and the library header says so.
- **The checksum is SHA-1** on today's pkgs (Apple's tooling picks it). Step 7's binding is as strong as that
  checksum; a collision would also need our key to sign the colliding value.
- **The RSA signature blob is not verified separately**; step 7 verifies the CMS signature, and the RSA
  block's certificates must name the same leaf.
- **A real wrongly signed pkg through the real pkgutil.** That needs a second signing identity in a keychain,
  and the fleet's rule is no keychain prompts. The certificate and CMS arms cover it with pkgutil stood in.
- **Two checks with no arm that isolates them:** the CMS blob having exactly one signer (an arm would need two
  signers, one of them our key, to get past the signer comparison), and verifying the chain at the leaf's own
  start time (an arm would need a chain whose certificates' validity windows differ). Both are cheap to keep and
  fail closed.
- **A `trap` for the scratch directory** is not set: a sourced function would replace its caller's trap. Every
  path through the check removes it.
- **`tools/check-served.js` and `build-installer-pkg.sh`** print or expand pkgs but do not gate on the signer.
