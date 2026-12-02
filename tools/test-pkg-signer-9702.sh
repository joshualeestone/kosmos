#!/usr/bin/env bash
# kosmos#9702: tools/lib/pkg-signer.sh decides which team signed a pkg from its certificates, not from the
# wording pkgutil prints. Hermetic: pkgutil and xar are stand-ins on PATH (pkgutil answers with an exit code,
# xar hands over a table of contents), and openssl is the machine's own. The real certificates are the
# served Kosmos.pkg's (test-support/pkg-signer-9702/served-toc.xml), and so are the pkg's first bytes (its header
# and its checksum, RSA and CMS signature blobs: served-head.b64); the wrong ones are made here.
REPO_REAL="$(cd "$(dirname "$0")/.." && pwd)"
LIB="$REPO_REAL/tools/lib/pkg-signer.sh"
REAL_TOC="$REPO_REAL/test-support/pkg-signer-9702/served-toc.xml"
. "$REPO_REAL/tools/lib/signing-identity.sh"
TEAM="$KOSMOS_SIGN_TEAM_ID"
fail=0
pass() { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }
T="$(mktemp -d "${TMPDIR:-/tmp}/test-pkg-signer.XXXXXX")" || exit 1
trap 'rm -rf "${T:?}"' EXIT

mkdir -p "$T/bin"
cat > "$T/bin/pkgutil" <<'EOF'
#!/usr/bin/env bash
exit "${FAKE_PKGUTIL_RC:-0}"
EOF
cat > "$T/bin/xar" <<'EOF'
#!/usr/bin/env bash
for a in "$@"; do case "$a" in --dump-toc=*) [ -f "${FAKE_TOC:-}" ] || exit 1; cp "$FAKE_TOC" "${a#--dump-toc=}" || exit 1 ;; esac; done
EOF
chmod +x "$T/bin/pkgutil" "$T/bin/xar"
openssl base64 -d -in "$REPO_REAL/test-support/pkg-signer-9702/served-head.b64" -out "$T/served.pkg"
HEAP=4922   # the served pkg's header (28) plus its compressed table of contents (4894)

# check <toc> [team] [pkgutil rc] [pkg]: prints the line, then RC=<n>
check() {
  PATH="$T/bin:$PATH" FAKE_TOC="$1" FAKE_PKGUTIL_RC="${3:-0}" bash -c '. "$1"; kosmos_pkg_signer_check "$2" "$3"; echo "RC=$?"' _ "$LIB" "${4:-$T/served.pkg}" "${2-$TEAM}"
}
# toc <out> <pem...> [-- <pem...>]: a table of contents whose <signature> carries the first list, and whose
# <x-signature> carries the second; with no --, the same list (an empty one after a bare --). The checksum and
# blob locations are the served pkg's.
toc() {
  local out="$1" p sig="" xs="" x=0; shift
  for p in "$@"; do
    if [ "$p" = -- ]; then x=1; continue; fi
    p="<X509Certificate>$(openssl x509 -in "$p" -outform DER | openssl base64)</X509Certificate>"
    if [ "$x" = 1 ]; then xs="$xs$p"; else sig="$sig$p"; fi
  done
  [ "$x" = 1 ] || xs="$sig"
  { echo '<xar><toc><checksum style="sha1"><size>20</size><offset>0</offset></checksum>'
    echo "<signature style=\"RSA\"><offset>20</offset><size>256</size><KeyInfo><X509Data>$sig</X509Data></KeyInfo></signature>"
    echo "<x-signature style=\"CMS\"><offset>276</offset><size>9216</size><KeyInfo><X509Data>$xs</X509Data></KeyInfo></x-signature>"
    echo '</toc></xar>'; } > "$out"
}
# mkpkg <out> <checksum> <rsa> <cms>: the served pkg's header and compressed table of contents, then those
# three blobs in the served pkg's order.
mkpkg() {
  { head -c "$HEAP" "$T/served.pkg"; cat "$2" "$3" "$4"; } > "$1"
}
# fake <dir> <leaf OU> <installer extension yes|no> [root name]: a chain that copies Apple's names and
# extensions, under a root of our own making (named Apple Root CA unless a name is given).
fake() {
  local d="$1" ou="$2" inst="$3" rcn="${4:-Apple Root CA}" ext=leaf
  mkdir -p "$d"
  cnf() { local f="$1"; shift
    { printf '[req]\ndistinguished_name = dn\nprompt = no\n[dn]\n'; printf '%s\n' "$@"
      printf '[ca]\nbasicConstraints = critical,CA:TRUE\nkeyUsage = critical,keyCertSign,cRLSign\n'
      printf '[inter]\nbasicConstraints = critical,CA:TRUE\nkeyUsage = critical,keyCertSign,cRLSign\n1.2.840.113635.100.6.2.6 = ASN1:NULL\n'
      printf '[leaf]\nbasicConstraints = critical,CA:FALSE\nkeyUsage = critical,digitalSignature\n1.2.840.113635.100.6.1.14 = critical,ASN1:NULL\n'
      printf '[leafnoinst]\nbasicConstraints = critical,CA:FALSE\nkeyUsage = critical,digitalSignature\n'; } > "$f"; }
  cnf "$d/root.cnf" "C = US" "O = Apple Inc." "OU = Apple Certification Authority" "CN = $rcn"
  cnf "$d/inter.cnf" "C = US" "O = Apple Inc." "OU = G2" "CN = Developer ID Certification Authority"
  cnf "$d/leaf.cnf" "C = US" "O = $KOSMOS_SIGN_TEAM_NAME" "OU = $ou" "CN = Developer ID Installer: $KOSMOS_SIGN_TEAM_NAME ($ou)"
  [ "$inst" = yes ] || ext=leafnoinst
  openssl req -x509 -newkey rsa:2048 -nodes -keyout "$d/root.key" -out "$d/root.pem" -days 3650 -config "$d/root.cnf" -extensions ca >/dev/null 2>&1 \
  && openssl req -new -newkey rsa:2048 -nodes -keyout "$d/inter.key" -out "$d/inter.csr" -config "$d/inter.cnf" >/dev/null 2>&1 \
  && openssl x509 -req -in "$d/inter.csr" -CA "$d/root.pem" -CAkey "$d/root.key" -set_serial 2 -days 3650 -extfile "$d/inter.cnf" -extensions inter -out "$d/inter.pem" >/dev/null 2>&1 \
  && openssl req -new -newkey rsa:2048 -nodes -keyout "$d/leaf.key" -out "$d/leaf.csr" -config "$d/leaf.cnf" >/dev/null 2>&1 \
  && openssl x509 -req -in "$d/leaf.csr" -CA "$d/inter.pem" -CAkey "$d/inter.key" -set_serial 3 -days 3650 -extfile "$d/leaf.cnf" -extensions "$ext" -out "$d/leaf.pem" >/dev/null 2>&1
}
has() { case "$1" in *"$2"*) true ;; *) false ;; esac; }

# The served certificates, as PEM, for the arms that mix them with others.
mkdir -p "$T/real"
got="$(bash -c '. "$1"; _kps_certs "$2" signature "$3"' _ "$LIB" "$REAL_TOC" "$T/real")"
[ "$got" = "1 3" ] && [ -s "$T/real/c1.pem" ] && [ -s "$T/real/c3.pem" ] && pass "fixture: one signature block, three certificates, decoded" || bad "fixture: the served certificates read as '$got'"

# 1. The served Kosmos.pkg's certificates: ours. Its table of contents has both blocks, naming the same leaf.
out="$(check "$REAL_TOC")"
has "$out" "Developer ID Installer, team $TEAM, chained to Apple Root CA" && has "$out" "RC=0" && pass "the served pkg's certificates pass, and the line names the team" || bad "served certificates: $out"

# 2. The signature itself does not verify: refused before any certificate is read.
out="$(check "$REAL_TOC" "$TEAM" 1)"
has "$out" "the signature does NOT verify" && has "$out" "RC=1" && pass "pkgutil's non-zero exit refuses, whatever the certificates say" || bad "pkgutil rc 1: $out"

# 3. The table of contents cannot be read.
out="$(check "$T/none.xml")"
has "$out" "could NOT be read" && has "$out" "RC=1" && pass "an unreadable table of contents refuses" || bad "no toc: $out"

# 4. Another team's signature (the served certificates, held to a team that is not theirs).
out="$(check "$REAL_TOC" ZZZZZZZZZZ)"
has "$out" "signed by team $TEAM" && has "$out" "NOT ours (ZZZZZZZZZZ)" && has "$out" "RC=1" && pass "a signature by a team that is not ours refuses, and names the team" || bad "other team: $out"

# 5. A chain under a root that is not Apple's refuses.
if fake "$T/f" "$TEAM" yes; then
  toc "$T/f.xml" "$T/f/leaf.pem" "$T/f/inter.pem" "$T/f/root.pem"
  printed="$(openssl x509 -noout -subject -nameopt RFC2253 -in "$T/f/leaf.pem")"
  printf '%s\n' "$printed" | grep -qF "Developer ID Installer: $KOSMOS_SIGN_TEAM_NAME ($TEAM)" && pass "CONTROL: the test chain carries our installer's name, so only its root can refuse it" || bad "the test leaf does not carry our name: $printed"
  out="$(check "$T/f.xml")"
  has "$out" "NOT Apple Root CA" && has "$out" "RC=1" && pass "a chain under a root that is not Apple's refuses" || bad "other root: $out"
else bad "could not make the test chain"; fi

# The arms below reuse the test chain from arm 5.
[ -s "$T/f/leaf.pem" ] && [ -s "$T/f/leaf.key" ] || bad "the test chain from arm 5 is missing; the arms that reuse it fail for that reason"

# 6. Our team in the OU, but the leaf lacks the Developer ID Installer extension.
if fake "$T/g" "$TEAM" no; then
  toc "$T/g.xml" "$T/g/leaf.pem" "$T/g/inter.pem" "$T/g/root.pem"
  out="$(check "$T/g.xml")"
  has "$out" "NOT a Developer ID Installer certificate" && has "$out" "RC=1" && pass "a leaf without the Developer ID Installer extension refuses" || bad "no installer extension: $out"
else bad "could not make the extension-less chain"; fi

# 7. The certificate after the leaf is not a Developer ID CA (the served leaf stands in for it).
toc "$T/h.xml" "$T/real/c1.pem" "$T/real/c1.pem" "$T/real/c3.pem"
out="$(check "$T/h.xml")"
has "$out" "issuer is NOT Apple's Developer ID CA" && has "$out" "RC=1" && pass "an intermediate without the Developer ID CA extension refuses" || bad "no CA extension: $out"

# 8. Every name, extension and root right, but the intermediate did not issue the leaf.
toc "$T/i.xml" "$T/real/c1.pem" "$T/f/inter.pem" "$T/real/c3.pem"
out="$(check "$T/i.xml")"
has "$out" "does NOT chain to Apple Root CA" && has "$out" "RC=1" && pass "a leaf the carried intermediate did not issue refuses" || bad "broken chain: $out"

# 9. Too few certificates (and, after it, too many).
toc "$T/j.xml" "$T/real/c1.pem" "$T/real/c3.pem"
out="$(check "$T/j.xml")"
has "$out" "carries 2 certificate(s)" && has "$out" "RC=1" && pass "a signature with fewer than three certificates refuses" || bad "two certs: $out"

# 10. The two signature blocks name different leaves.
toc "$T/k.xml" "$T/real/c1.pem" "$T/real/c2.pem" "$T/real/c3.pem" -- "$T/f/leaf.pem" "$T/real/c2.pem" "$T/real/c3.pem"
out="$(check "$T/k.xml")"
has "$out" "do NOT name the same signing certificate" && has "$out" "RC=1" && pass "an x-signature naming another leaf refuses" || bad "two leaves: $out"

# 11. No x-signature block: there is no CMS signature to verify.
awk '/<x-signature/{p=1} !p{print} /<\/x-signature>/{p=0}' "$REAL_TOC" > "$T/l.xml"
out="$(check "$T/l.xml")"
has "$out" "has 1 signature and 0 x-signature block(s)" && has "$out" "RC=1" && pass "a table of contents with no x-signature refuses" || bad "no x-signature: $out"

# 12. A leaf with a second OU (one of them ours) is not read as ours. The OU is judged before any chain step,
#     so the test intermediate signs it. Ours is the OU openssl prints first, so only the one-OU rule can
#     refuse it. (A repeated key in an openssl config keeps only the last value; numbered keys keep both.)
cnf "$T/f/leaf2.cnf" "C = US" "O = $KOSMOS_SIGN_TEAM_NAME" "0.OU = $TEAM" "1.OU = OTHERTEAM1" "CN = Developer ID Installer: $KOSMOS_SIGN_TEAM_NAME ($TEAM)"
if openssl req -new -key "$T/f/leaf.key" -out "$T/f/leaf2.csr" -config "$T/f/leaf2.cnf" >/dev/null 2>&1 \
   && openssl x509 -req -in "$T/f/leaf2.csr" -CA "$T/f/inter.pem" -CAkey "$T/f/inter.key" -set_serial 4 -days 30 -extfile "$T/f/leaf2.cnf" -extensions leaf -out "$T/f/leaf2.pem" >/dev/null 2>&1; then
  ous="$(openssl x509 -noout -subject -nameopt multiline -in "$T/f/leaf2.pem" | grep -c 'organizationalUnitName')"
  [ "$ous" = 2 ] && pass "CONTROL: the two-OU leaf carries two OUs" || bad "the two-OU leaf carries $ous OU(s)"
  toc "$T/m.xml" "$T/f/leaf2.pem" "$T/f/inter.pem" "$T/f/root.pem"
  out="$(check "$T/m.xml")"
  has "$out" "NOT ours" && has "$out" "RC=1" && pass "a leaf with two OUs is not read as ours" || bad "two OUs: $out"
else bad "could not make the two-OU leaf"; fi

# 13. Two signature blocks refuse: the served table of contents with a second one added (one x-signature, so
#     only the signature count can refuse it).
sed -n '/<signature/,/<\/signature>/p' "$T/f.xml" > "$T/n.extra"
[ "$(grep -c '<signature' "$T/n.extra")" = 1 ] && [ "$(grep -c 'x-signature' "$T/n.extra")" = 0 ] \
  || bad "the extra signature block did not come out as exactly one <signature> element"
awk -v extra="$T/n.extra" '{print} /<\/signature>/{while ((getline l < extra) > 0) print l}' "$REAL_TOC" > "$T/n.xml"
out="$(check "$T/n.xml")"
has "$out" "has 2 signature and 1 x-signature block(s)" && has "$out" "RC=1" && pass "a second signature block refuses" || bad "second block: $out"

# 14. Two x-signature blocks refuse the same way.
toc "$T/o.xml" "$T/real/c1.pem" "$T/real/c2.pem" "$T/real/c3.pem" -- "$T/real/c1.pem"
sed 's|</toc></xar>||' "$T/o.xml" > "$T/o2.xml"; sed -n '/<x-signature/,/<\/x-signature>/p' "$T/o.xml" >> "$T/o2.xml"; echo '</toc></xar>' >> "$T/o2.xml"
out="$(check "$T/o2.xml")"
has "$out" "has 1 signature and 2 x-signature block(s)" && has "$out" "RC=1" && pass "two x-signature blocks refuse" || bad "two x-signatures: $out"

# 15. An x-signature block with no certificate in it refuses (it cannot be shown to name the same leaf).
toc "$T/p.xml" "$T/real/c1.pem" "$T/real/c2.pem" "$T/real/c3.pem" --
out="$(check "$T/p.xml")"
has "$out" "do NOT name the same signing certificate" && has "$out" "RC=1" && pass "an empty x-signature block refuses" || bad "empty x-signature: $out"

# 16. The same served table of contents with every line break removed still reads as ours.
tr -d '\n' < "$REAL_TOC" > "$T/q.xml"
out="$(check "$T/q.xml")"
has "$out" "chained to Apple Root CA" && has "$out" "RC=0" && pass "the served table of contents on one line still passes" || bad "one-line toc: $out"

# 17. No team to compare with.
out="$(check "$REAL_TOC" "")"
has "$out" "NOT checked: no team id" && has "$out" "RC=1" && pass "an empty team id refuses" || bad "empty team: $out"

# Step 7, the CMS blob. Rebuilt pkgs: the served header and table of contents, then the served checksum and RSA
# blob, then a CMS blob.
dd if="$T/served.pkg" of="$T/sum.bin" bs=1 skip="$HEAP" count=20 2>/dev/null
dd if="$T/served.pkg" of="$T/rsa.bin" bs=1 skip="$((HEAP + 20))" count=256 2>/dev/null
dd if="$T/served.pkg" of="$T/cms.der" bs=1 skip="$((HEAP + 276))" count=9216 2>/dev/null
dd if="$T/served.pkg" of="$T/toc.z" bs=1 skip=28 count="$((HEAP - 28))" 2>/dev/null

# 18. CONTROL: the served blobs in a rebuilt pkg pass, so the arms below refuse for their own reason.
mkpkg "$T/r.pkg" "$T/sum.bin" "$T/rsa.bin" "$T/cms.der"
out="$(check "$REAL_TOC" "$TEAM" 0 "$T/r.pkg")"
has "$out" "chained to Apple Root CA" && has "$out" "RC=0" && pass "CONTROL: a pkg rebuilt from the served blobs passes" || bad "rebuilt pkg: $out"

# 19. The table of contents lists our certificates, but the CMS blob was signed by another key.
openssl cms -sign -binary -in "$T/sum.bin" -signer "$T/f/leaf.pem" -inkey "$T/f/leaf.key" -certfile "$T/f/inter.pem" -outform DER -out "$T/cms2.der" 2>/dev/null
mkpkg "$T/s.pkg" "$T/sum.bin" "$T/rsa.bin" "$T/cms2.der"
sed "s|<size>9216</size>|<size>$(wc -c < "$T/cms2.der" | tr -d ' ')</size>|" "$REAL_TOC" > "$T/s.xml"
openssl cms -verify -binary -inform DER -in "$T/cms2.der" -content "$T/sum.bin" -noverify -out /dev/null 2>/dev/null \
  && pass "CONTROL: the other key's CMS blob verifies over the checksum" || bad "the other key's CMS blob does not verify"
out="$(check "$T/s.xml" "$TEAM" 0 "$T/s.pkg")"
has "$out" "made by a DIFFERENT certificate than the leaf it lists" && has "$out" "RC=1" && pass "a CMS blob signed by another key refuses, though the listed certificates are ours" || bad "other signer: $out"

# 20. The CMS blob does not verify over the pkg's checksum: a byte near the end of its DER, inside the signature
#     value, changed. The blob is BER of indefinite length in a zero-padded slot, so the signer's signature
#     value is found by its header: the first 256-byte OCTET STRING, 04 82 01 00.
sv="$(od -An -v -t u1 "$T/cms.der" | awk '{ for (i = 1; i <= NF; i++) b[n++] = $i }
  END { for (i = 0; i <= n - 4; i++) if (b[i] == 4 && b[i+1] == 130 && b[i+2] == 1 && b[i+3] == 0) { print i; exit } }')"
{ head -c "$((sv + 100))" "$T/cms.der"; printf 'X'; tail -c "+$((sv + 102))" "$T/cms.der"; } > "$T/cms3.der"
cmp -s "$T/cms.der" "$T/cms3.der" && bad "the changed CMS blob is the same as the served one"
mkpkg "$T/u.pkg" "$T/sum.bin" "$T/rsa.bin" "$T/cms3.der"
out="$(check "$REAL_TOC" "$TEAM" 0 "$T/u.pkg")"
has "$out" "does NOT verify over the pkg's checksum" && has "$out" "RC=1" && pass "a CMS blob that does not verify over the checksum refuses" || bad "bad cms: $out"

# 21. Not a xar header.
{ printf 'XAR?'; tail -c +5 "$T/r.pkg"; } > "$T/v.pkg"
out="$(check "$REAL_TOC" "$TEAM" 0 "$T/v.pkg")"
has "$out" "xar header could NOT be read" && has "$out" "RC=1" && pass "a pkg without a xar header refuses" || bad "bad header: $out"

# 22. The pkg ends before its CMS blob does.
head -c 5000 "$T/r.pkg" > "$T/w.pkg"
out="$(check "$REAL_TOC" "$TEAM" 0 "$T/w.pkg")"
has "$out" "could NOT be read from the pkg" && has "$out" "RC=1" && pass "a pkg cut short of its CMS blob refuses" || bad "short pkg: $out"

# 23. A table of contents that does not say where the checksum is.
awk '/<checksum/{p=1} !p{print} /<\/checksum>/{p=0}' "$REAL_TOC" > "$T/x.xml"
out="$(check "$T/x.xml" "$TEAM" 0 "$T/r.pkg")"
has "$out" "does not say where its checksum" && has "$out" "RC=1" && pass "a table of contents with no checksum location refuses" || bad "no checksum: $out"

# 24. The checksum is not the hash of the table of contents.
{ head -c 19 "$T/sum.bin"; printf 'X'; } > "$T/sum2.bin"
mkpkg "$T/y.pkg" "$T/sum2.bin" "$T/rsa.bin" "$T/cms.der"
out="$(check "$REAL_TOC" "$TEAM" 0 "$T/y.pkg")"
has "$out" "checksum does NOT match its table of contents" && has "$out" "RC=1" && pass "a checksum that is not the table of contents' hash refuses" || bad "bad checksum: $out"

# 25. A CMS blob size past the bound is refused before anything is read.
sed "s|<size>9216</size>|<size>65537</size>|" "$REAL_TOC" > "$T/z.xml"
out="$(check "$T/z.xml" "$TEAM" 0 "$T/r.pkg")"
has "$out" "in sizes that make sense" && has "$out" "RC=1" && pass "a CMS blob size over 64 KiB refuses" || bad "big size: $out"

# 26. Two checksum blocks: nothing says which one the heap's checksum is (only the block count refuses this).
awk '{print} /<\/checksum>/{print "  <checksum style=\"sha1\"><size>20</size><offset>0</offset></checksum>"}' "$REAL_TOC" > "$T/aa.xml"
out="$(check "$T/aa.xml" "$TEAM" 0 "$T/r.pkg")"
has "$out" "in sizes that make sense" && has "$out" "RC=1" && pass "a table of contents with two checksum blocks refuses" || bad "two checksums: $out"

# 27. Four certificates: a chain is a leaf, an intermediate and a root, no more.
toc "$T/ab.xml" "$T/real/c1.pem" "$T/real/c2.pem" "$T/real/c2.pem" "$T/real/c3.pem"
out="$(check "$T/ab.xml")"
has "$out" "carries 4 certificate(s)" && has "$out" "RC=1" && pass "a signature with four certificates refuses" || bad "four certs: $out"

# 28. Only the pinned root is trusted. A test chain under a test root of its own name, carrying the real Apple
#     Root CA as its last certificate (so the pin passes), with the test root in the machine's trust store
#     (SSL_CERT_DIR), refuses at the chain step. Its CMS blob is the test leaf's own, so only the chain step can
#     refuse it.
if fake "$T/t" "$TEAM" yes "Kosmos Test Root"; then
  mkdir -p "$T/store"; cp "$T/t/root.pem" "$T/store/$(openssl x509 -hash -noout -in "$T/t/root.pem").0"
  # The control is the same store, reached the same way (SSL_CERT_DIR, no flag naming it). An openssl that does not
  # read SSL_CERT_DIR (LibreSSL) cannot be fooled by the store, so the arm below proves nothing there and says so.
  if SSL_CERT_DIR="$T/store" openssl verify -ignore_critical -purpose any -untrusted "$T/t/inter.pem" "$T/t/leaf.pem" >/dev/null 2>&1; then
    pass "CONTROL: this openssl trusts the store through SSL_CERT_DIR, so the arm below is armed"; armed=1
  else
    echo "  NOTE  this openssl does not read SSL_CERT_DIR, so the trust-store arm below is not armed here (it is under OpenSSL 3 and later)"; armed=0
  fi
  openssl cms -sign -binary -in "$T/sum.bin" -signer "$T/t/leaf.pem" -inkey "$T/t/leaf.key" -certfile "$T/t/inter.pem" -outform DER -out "$T/cmst.der" 2>/dev/null
  mkpkg "$T/ac.pkg" "$T/sum.bin" "$T/rsa.bin" "$T/cmst.der"
  toc "$T/ac.xml" "$T/t/leaf.pem" "$T/t/inter.pem" "$T/real/c3.pem"
  sed "s|<size>9216</size>|<size>$(wc -c < "$T/cmst.der" | tr -d ' ')</size>|" "$T/ac.xml" > "$T/ac2.xml"
  out="$(SSL_CERT_DIR="$T/store" check "$T/ac2.xml" "$TEAM" 0 "$T/ac.pkg")"
  has "$out" "does NOT chain to Apple Root CA" && has "$out" "RC=1" && pass "a root in the machine's store is not trusted in place of Apple Root CA$([ "$armed" = 1 ] || printf ' (not armed under this openssl)')" || bad "trust store: $out"
else bad "could not make the test-root chain"; fi

# 29. A sha256 checksum (32 bytes) is checked as sha256: the served certificates, the sha256 of the served
#     table of contents, and a CMS blob over it by the test key. It gets past the checksum to the signer step.
openssl dgst -sha256 -binary -out "$T/sum256.bin" "$T/toc.z" 2>/dev/null
openssl cms -sign -binary -in "$T/sum256.bin" -signer "$T/f/leaf.pem" -inkey "$T/f/leaf.key" -certfile "$T/f/inter.pem" -outform DER -out "$T/cms256.der" 2>/dev/null
mkpkg "$T/ad.pkg" "$T/sum256.bin" "$T/rsa.bin" "$T/cms256.der"
sed -e 's|<size>20</size>|<size>32</size>|' -e 's|<offset>20</offset>|<offset>32</offset>|' -e 's|<offset>276</offset>|<offset>288</offset>|' \
    -e "s|<size>9216</size>|<size>$(wc -c < "$T/cms256.der" | tr -d ' ')</size>|" "$REAL_TOC" > "$T/ad.xml"
out="$(check "$T/ad.xml" "$TEAM" 0 "$T/ad.pkg")"
has "$out" "made by a DIFFERENT certificate" && has "$out" "RC=1" && pass "a sha256 checksum is checked as sha256 (it reaches the signer step)" || bad "sha256: $out"

# 30. A header claiming a compressed table of contents over 1 MiB refuses before reading it.
{ printf 'xar!\000\034\000\001\000\000\000\000\000\020\000\001'; tail -c +17 "$T/r.pkg"; } > "$T/ae.pkg"
out="$(check "$REAL_TOC" "$TEAM" 0 "$T/ae.pkg")"
has "$out" "xar header could NOT be read" && has "$out" "RC=1" && pass "a table of contents over 1 MiB refuses" || bad "big toc: $out"

# 31. A header that says it is not 28 bytes (here 27) refuses: the table of contents is read from byte 28.
{ printf 'xar!\000\033'; tail -c +7 "$T/r.pkg"; } > "$T/af.pkg"
out="$(check "$REAL_TOC" "$TEAM" 0 "$T/af.pkg")"
has "$out" "xar header is 27 bytes, not the 28 this check reads" && has "$out" "RC=1" && pass "a header size other than 28 refuses" || bad "header size: $out"

echo ""
if [ "$fail" = 0 ]; then echo "test-pkg-signer-9702: ALL PASS"; else echo "test-pkg-signer-9702: FAILURES above"; exit 1; fi
