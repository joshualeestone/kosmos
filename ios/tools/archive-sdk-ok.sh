#!/bin/bash
# kosmos#11677: is an archived app built against an SDK the iPhone Duo gives its whole inner display to (iphoneos27.1 or
# later)? An app built against an older SDK runs there in a narrower window, with an empty strip where its tab bar belongs.
#
#   ios/tools/archive-sdk-ok.sh <DTSDKName>       e.g. iphoneos27.2
#
# Exit 0 with one line when it is new enough, 1 when it is older, 2 when the name cannot be read as iphoneos<major>[.<minor>].
sdk="${1:-}"
case "$sdk" in
  iphoneos[0-9]*) ;;
  *) echo "archive-sdk-ok: '$sdk' is not an iphoneos SDK name" >&2; exit 2 ;;
esac
v="${sdk#iphoneos}"
major="${v%%.*}"
if [ "$major" = "$v" ]; then minor=0; else minor="${v#*.}"; minor="${minor%%.*}"; fi
case "$major" in ''|*[!0-9]*) echo "archive-sdk-ok: '$sdk' has no readable major version" >&2; exit 2 ;; esac
case "$minor" in ''|*[!0-9]*) echo "archive-sdk-ok: '$sdk' has no readable minor version" >&2; exit 2 ;; esac
if [ "$major" -gt 27 ] || { [ "$major" -eq 27 ] && [ "$minor" -ge 1 ]; }; then
  echo "archive-sdk-ok: $sdk is iphoneos27.1 or later"
  exit 0
fi
echo "archive-sdk-ok: built against $sdk; the iPhone Duo needs iphoneos27.1 or later" >&2
exit 1
