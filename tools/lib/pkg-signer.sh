# Which team signed an installer pkg, read from its certificates (kosmos#9702).
#
# Sourced, never run. Defines kosmos_pkg_signer_check, which verify-served.sh uses to decide "signed by our
# Developer ID Installer" from the pkg's own certificates and signature, never from pkgutil's printed wording.
#
# kosmos_pkg_signer_check <pkg> <team id>
#   Prints one line: what it found. Returns 0 only when every step holds:
#   1. pkgutil --check-signature exits 0 (the signature verifies; its printout is not read);
#   2. the pkg's table of contents (xar --dump-toc) has exactly one <signature> block and exactly one
#      <x-signature>; the signature carries three certificates, leaf, intermediate, root; the x-signature
#      carries the same leaf;
#   3. the leaf's subject has exactly one OU, and it is <team id>;
#   4. the leaf carries Apple's Developer ID Installer extension (1.2.840.113635.100.6.1.14), and the
#      certificate after it Apple's Developer ID CA extension (1.2.840.113635.100.6.2.6);
#   5. the last certificate is Apple Root CA, by SHA-256 fingerprint;
#   6. openssl verifies leaf to root through the intermediate, at the leaf's own start time, trusting only
#      that root (-trusted: -CAfile would also trust the machine's store under OpenSSL 3 and later)
#      (step 1 already judged trust and time; this step judges who issued whom);
#   7. the pkg's checksum (from its heap) is the hash of its compressed table of contents, and the
#      x-signature's CMS blob, read from the heap, verifies over that checksum, and the one
#      certificate that signed it is that same leaf, byte for byte. This verifies the signature ourselves
#      and ties steps 2 to 6 to it: the certificate lists in the table of contents are otherwise only what
#      the pkg says about itself.
#   The order is the order of the checks, so the line names the first one that failed.
#
# Uses pkgutil, xar, dd, od and openssl by name. macOS has them all (/usr/bin/openssl is LibreSSL; a
# Homebrew OpenSSL earlier on PATH also works), and a test can stand in for pkgutil, xar and dd.
# NOTE: the table of contents must come from xar --dump-toc, which writes it back out from its own parse: a
# comment or CDATA section in the archive does not survive it (measured). The parser below does not
# understand either, so do not point it at a table of contents read any other way.

KOSMOS_APPLE_ROOT_CA_SHA256="B0B1730ECBC7FF4505142C49F1295E6EDA6BCAED7E2C68C5BE91B5A11001F024"

# _kps_certs <toc.xml> <element> <out dir>: prints "<blocks> <certs>": how many <element> blocks the table of
# contents has, and how many X509Certificate entries the FIRST of them carries, written as c1.pem, c2.pem, ...
# in document order. The whole file is one awk record, so line breaks inside or between tags do not matter.
# "<signature" never matches inside "<x-signature" or "</signature".
_kps_certs() {
  local toc="$1" el="$2" out="$3" counts n i f
  counts="$(awk -v el="$el" -v out="$out" -v mode=certs "$_KPS_AWK" "$toc")" || return 1
  n="${counts#* }"; [ "$n" -ge 0 ] 2>/dev/null || return 1
  i=0; while [ "$i" -lt "$n" ]; do
    i=$((i + 1)); f="$out/c$i"
    openssl base64 -d -A -in "$f.b64" -out "$f.der" 2>/dev/null && openssl x509 -inform DER -in "$f.der" -out "$f.pem" 2>/dev/null || return 1
  done
  printf '%s\n' "$counts"
}

# _kps_loc <toc.xml> <element>: prints "<blocks> <offset> <size>": how many <element> blocks there are, and the
# first <offset> and <size> inside the first of them (where its bytes sit in the heap), or -1 when missing.
_kps_loc() { awk -v el="$2" -v mode=loc "$_KPS_AWK" "$1"; }

# _kps_bytes <file> <skip> <count> <out>: copies count bytes from skip, and fails unless all of them came.
_kps_bytes() {
  dd if="$1" of="$4" bs=1 skip="$2" count="$3" 2>/dev/null || return 1
  [ "$(wc -c < "$4" | tr -d ' ')" = "$3" ]
}

_KPS_AWK='
  BEGIN { RS = "\001" }
  { s = s $0 }
  function tag(b, t,   a, z) { a = index(b, "<" t ">"); if (a == 0) return -1
    b = substr(b, a + length(t) + 2); z = index(b, "</" t ">"); if (z == 0) return -1
    b = substr(b, 1, z - 1); gsub(/[ \t\r\n]/, "", b); return (b ~ /^[0-9]+$/ && length(b) <= 9) ? b + 0 : -1 }
  END {
    open = "<" el; ol = length(open); blocks = 0; first = 0; pos = 0; t = s
    while ((i = index(t, open)) > 0) {
      c = substr(t, i + ol, 1)
      if (c == " " || c == ">" || c == "\t" || c == "\n" || c == "\r") { blocks++; if (!first) first = pos + i }
      pos += i + ol - 1; t = substr(t, i + ol)
    }
    b = ""
    if (first) { b = substr(s, first); e = index(b, "</" el ">"); if (e == 0) { print blocks, -1, -1; exit } b = substr(b, 1, e - 1) }
    if (mode == "loc") { if (first) print blocks, tag(b, "offset"), tag(b, "size"); else print blocks, -1, -1; exit }
    n = 0
    while ((a = index(b, "<X509Certificate>")) > 0) {
      b = substr(b, a + 17); z = index(b, "</X509Certificate>"); if (z == 0) { print blocks, -1; exit }
      cert = substr(b, 1, z - 1); gsub(/[ \t\r\n]/, "", cert)
      n++; f = out "/c" n ".b64"; printf "%s\n", cert > f; close(f); b = substr(b, z + 18)
    }
    print blocks, n }'

# _kps_epoch "<Mon DD HH:MM:SS YYYY GMT>": seconds since 1970, in awk so it runs the same on every platform.
_kps_epoch() {
  printf '%s\n' "$1" | awk '{
    m = index("JanFebMarAprMayJunJulAugSepOctNovDec", $1); if (m == 0 || $4 !~ /^[0-9]+$/) exit 1
    m = (m + 2) / 3; d = $2 + 0; y = $4 + 0; split($3, t, ":")
    if (m <= 2) { y--; m += 12 }
    days = 365 * y + int(y / 4) - int(y / 100) + int(y / 400) + int((153 * (m - 3) + 2) / 5) + d - 719469
    printf "%d\n", days * 86400 + t[1] * 3600 + t[2] * 60 + t[3] }'
}

kosmos_pkg_signer_check() {
  local pkg="$1" team="${2:-}" d sc xc n ous ou fp nb at i hs tc heap cb co cs xb xo xz rc=1
  [ -n "$team" ] || { echo "NOT checked: no team id to compare with"; return 1; }
  pkgutil --check-signature "$pkg" >/dev/null 2>&1 || { echo "the signature does NOT verify (pkgutil --check-signature exited non-zero)"; return 1; }
  d="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-pkgsig.XXXXXX")" || { echo "NOT checked: no scratch directory"; return 1; }
  mkdir "$d/s" "$d/x" || { rm -rf "${d:?}"; echo "NOT checked: no scratch directory"; return 1; }
  while :; do
    if ! xar -f "$pkg" --dump-toc="$d/toc.xml" >/dev/null 2>&1 || [ ! -s "$d/toc.xml" ]; then
      echo "its certificates could NOT be read (xar --dump-toc failed)"; break; fi
    sc="$(_kps_certs "$d/toc.xml" signature "$d/s")" || { echo "its certificates could NOT be decoded"; break; }
    xc="$(_kps_certs "$d/toc.xml" x-signature "$d/x")" || { echo "its x-signature certificates could NOT be decoded"; break; }
    # Exactly one of each, so the certificates checked here are the ones whose signature is verified in step 7.
    if [ "${sc% *}" != 1 ] || [ "${xc% *}" != 1 ]; then
      echo "its table of contents has ${sc% *} signature and ${xc% *} x-signature block(s), not one of each"; break; fi
    n="${sc#* }"
    if [ "$n" != 3 ]; then echo "its signature carries $n certificate(s), not a leaf, an intermediate and a root"; break; fi
    if ! cmp -s "$d/s/c1.der" "$d/x/c1.der"; then   # an empty x-signature has no c1.der: refused
      echo "its two signature blocks do NOT name the same signing certificate"; break; fi
    ous="$(openssl x509 -noout -subject -nameopt multiline -in "$d/s/c1.pem" 2>/dev/null | awk -F'= ' '/^ *organizationalUnitName *=/ { print $2 }')"
    ou="$(printf '%s\n' "$ous" | sed -n 1p)"
    if [ -z "$ous" ] || [ "$(printf '%s\n' "$ous" | wc -l | tr -d ' ')" != 1 ] || [ "$ou" != "$team" ]; then
      echo "signed by team ${ou:-none} (leaf OU: $(printf '%s' "$ous" | tr '\n' ' ')), NOT ours ($team)"; break; fi
    # An extension is a line of its own in the text form, "<spaces><oid>:", so match exactly that.
    openssl x509 -noout -text -in "$d/s/c1.pem" > "$d/c1.txt" 2>/dev/null
    if ! grep -qE '^ +1\.2\.840\.113635\.100\.6\.1\.14:' "$d/c1.txt"; then
      echo "team $ou, but the leaf is NOT a Developer ID Installer certificate"; break; fi
    openssl x509 -noout -text -in "$d/s/c2.pem" > "$d/c2.txt" 2>/dev/null
    if ! grep -qE '^ +1\.2\.840\.113635\.100\.6\.2\.6:' "$d/c2.txt"; then
      echo "team $ou, but the leaf's issuer is NOT Apple's Developer ID CA"; break; fi
    fp="$(openssl x509 -noout -fingerprint -sha256 -in "$d/s/c$n.pem" 2>/dev/null)"; fp="${fp#*=}"; fp="$(printf '%s' "$fp" | tr -d ':' | tr 'a-f' 'A-F')"
    if [ "$fp" != "$KOSMOS_APPLE_ROOT_CA_SHA256" ]; then
      echo "team $ou, but the chain ends at a root that is NOT Apple Root CA (sha256 ${fp:0:16})"; break; fi
    nb="$(openssl x509 -noout -startdate -in "$d/s/c1.pem" 2>/dev/null)"; at="$(_kps_epoch "${nb#notBefore=}")" || at=""
    if [ -z "$at" ]; then echo "team $ou, but the leaf's start date could not be read (${nb:-none})"; break; fi
    : > "$d/mid.pem"; i=2; while [ "$i" -lt "$n" ]; do cat "$d/s/c$i.pem" >> "$d/mid.pem"; i=$((i + 1)); done
    if ! openssl verify -attime "$((at + 60))" -ignore_critical -purpose any -trusted "$d/s/c$n.pem" -untrusted "$d/mid.pem" "$d/s/c1.pem" >/dev/null 2>&1; then
      echo "team $ou, but the leaf does NOT chain to Apple Root CA through the certificates the pkg carries"; break; fi
    # 7. The heap starts after the binary header and the compressed table of contents (xar's own layout).
    read -r cb co cs <<< "$(_kps_loc "$d/toc.xml" checksum)"; read -r xb xo xz <<< "$(_kps_loc "$d/toc.xml" x-signature)"
    # A sha1 or sha256 checksum, and a CMS blob of at most 64 KiB (ours is 9 KB). With the 1 MiB bound on the
    # compressed table of contents below, the byte-at-a-time reads take a second or two at worst.
    if [ "$cb" != 1 ] || [ "${co:--1}" -lt 0 ] || { [ "$cs" != 20 ] && [ "$cs" != 32 ]; } || [ "${xo:--1}" -lt 0 ] \
       || [ "${xz:-0}" -le 0 ] || [ "$xz" -gt 65536 ]; then
      echo "team $ou, but the table of contents does not say where its checksum and CMS signature are, in sizes that make sense"; break; fi
    # magic "xar!", then the header's own size (2 bytes) and the compressed table of contents' (bytes 9-16,
    # at most 1 MiB; the served one is 4.9 KB)
    hs=""; tc=""; _kps_bytes "$pkg" 0 28 "$d/hdr" && read -r hs tc <<< "$(od -An -t u1 "$d/hdr" | awk '{ for (i = 1; i <= NF; i++) v[++n] = $i }
      END { if (n != 28 || v[1] != 120 || v[2] != 97 || v[3] != 114 || v[4] != 33) exit 1
            t = 0; for (i = 9; i <= 16; i++) t = t * 256 + v[i]; if (t > 1048576) exit 1; printf "%d %.0f\n", v[5] * 256 + v[6], t }')"
    # xar's header is 28 bytes: pkgutil reads the table of contents from there, so read it from nowhere else.
    if [ -z "$tc" ]; then echo "team $ou, but its xar header could NOT be read"; break; fi
    if [ "$hs" != 28 ]; then echo "team $ou, but its xar header is $hs bytes, not the 28 this check reads"; break; fi
    heap=$((hs + tc))
    if ! _kps_bytes "$pkg" "$hs" "$tc" "$d/toc.z" || ! _kps_bytes "$pkg" "$((heap + co))" "$cs" "$d/sum.bin" \
       || ! _kps_bytes "$pkg" "$((heap + xo))" "$xz" "$d/cms.der"; then
      echo "team $ou, but its checksum and CMS signature could NOT be read from the pkg"; break; fi
    # The digest follows the checksum's size; a size that disagrees with its style cannot match the hash below.
    if [ "$cs" = 20 ]; then i=-sha1; else i=-sha256; fi
    if ! openssl dgst "$i" -binary -out "$d/toc.sum" "$d/toc.z" 2>/dev/null || ! cmp -s "$d/toc.sum" "$d/sum.bin"; then
      echo "team $ou, but its checksum does NOT match its table of contents"; break; fi
    if ! openssl cms -verify -binary -inform DER -in "$d/cms.der" -content "$d/sum.bin" -noverify -signer "$d/signer.pem" -out /dev/null >/dev/null 2>&1; then
      echo "team $ou, but its CMS signature does NOT verify over the pkg's checksum"; break; fi
    if [ "$(grep -c 'BEGIN CERTIFICATE' "$d/signer.pem")" != 1 ] \
       || ! openssl x509 -in "$d/signer.pem" -outform DER -out "$d/signer.der" 2>/dev/null || ! cmp -s "$d/signer.der" "$d/s/c1.der"; then
      echo "team $ou, but its CMS signature was made by a DIFFERENT certificate than the leaf it lists"; break; fi
    echo "Developer ID Installer, team $ou, chained to Apple Root CA"; rc=0; break
  done
  rm -rf "${d:?}"
  return "$rc"
}
