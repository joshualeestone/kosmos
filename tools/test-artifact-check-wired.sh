#!/bin/bash
# The outside-in artifact audit is a cut step, not a memory (ownership note,
# 2026-08-26): release.sh must run tools/kosmos-artifact-check.sh after the
# flip (after 9d, before 10) against the served bytes, and fail the cut on red.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
FAILS=0; ok(){ echo "PASS  $1"; }; bad(){ echo "FAIL  $1"; FAILS=$((FAILS+1)); }
[ -x tools/kosmos-artifact-check.sh ] && ok "tools/kosmos-artifact-check.sh is present and executable" || bad "tools/kosmos-artifact-check.sh missing or not executable"
bash -n tools/kosmos-artifact-check.sh && ok "the check parses" || bad "the check does not parse"
# ⚠️ MATCHED ON THE HEADER, NOT ON `echo`. These read '^echo "== 9d\.' and went
# red the moment the phase headers started going through a `step` helper that
# records which phase a cut died in -- three assertions failing on a rename of
# the EMITTER, while the steps themselves were untouched and in the right order.
_hdr() { grep -nE '^(echo|step) "== '"$1"'\.' tools/release.sh | cut -d: -f1; }
L9d=$(_hdr 9d); L9e=$(_hdr 9e); L10=$(_hdr 10)
[ -n "$L9e" ] && ok "release.sh has a 9e step" || bad "release.sh has no 9e step"
[ -n "$L9d" ] && [ -n "$L9e" ] && [ -n "$L10" ] && [ "$L9d" -lt "$L9e" ] && [ "$L9e" -lt "$L10" ] && ok "9e sits after 9d (served bytes verified) and before 10 (the local board)" || bad "9e is not between 9d and 10 ($L9d/$L9e/$L10)"
sed -n "${L9e:-0},${L10:-0}p" tools/release.sh | grep -q 'kosmos-artifact-check.sh" --repo "\$MAIN_REPO"' && ok "9e runs the vendored check with --repo \$MAIN_REPO (the shared checkout, which has the site beside it)" || bad "9e must pass --repo \$MAIN_REPO: the frozen build tree has no ../chaoskosmos-site and the /setup check goes UNPROVEN (0.5.65)"
# #12037: 9e audits the version THIS cut served. Without --version the check reads the prod pointer, so a staging cut
# audited the previous prod build. Read as one call line, so a --version on another line cannot pass it.
# Captured first, then read with no pipe: under pipefail a `| grep -q` can fail because it matched (#8195).
_call9e=$(sed -n "${L9e:-0},${L10:-0}p" tools/release.sh | grep -E 'kosmos-artifact-check\.sh"')
_callre=$(grep -E 'kosmos-artifact-check\.sh"' tools/release-step8-rerun.sh)
grep -q -- '--version "\$V"' <<<"$_call9e" && ok "9e passes --version \$V, the version this cut served (not the prod pointer's)" || bad "9e must pass --version \$V: without it a staging cut audits the prod build (#12037)"
# The step 8 rerun runs 9e too, and it is staging only, so it needs the flag even more.
grep -q -- '--version "\$V"' <<<"$_callre" && ok "the step 8 rerun's 9e passes --version \$V too" || bad "tools/release-step8-rerun.sh's 9e must pass --version \$V: a rerun is staging only, so without it it always audits the prod build (#12037)"
sed -n "${L9e:-0},${L10:-0}p" tools/release.sh | grep -q '^  exit 1' && ok "a red audit exits the cut non-zero" || bad "a red audit does not fail the cut"
# the served-bytes constraint: the check must fetch from the site base, never read the staged tree
grep -q 'KOSMOS_SITE_BASE' tools/kosmos-artifact-check.sh && ! grep -q 'BUILD_ROOT\|STAGE/' tools/kosmos-artifact-check.sh && ok "the check reads the served site, not the staged tree" || bad "the check references the staged tree"
# #12037: the check itself audits what --version names, and says so, never "pointer names" a version the pointer does
# not name. A local site (file://) whose prod pointer names 1.0.1 and serves no tarball: the run stops at the served
# check, which is far enough to read which version it took. CONTROL: with no --version it takes the pointer's.
_site=$(mktemp -d "${TMPDIR:-/tmp}/artcheck-12037.XXXXXXXXXX") && trap 'rm -rf "$_site"' EXIT && printf '{"version":"1.0.1","sha256":"%064d"}\n' 0 > "$_site/latest.json"
_with=$(KOSMOS_RELEASE_BASE="file://$_site" KOSMOS_SITE_BASE="file://$_site" bash tools/kosmos-artifact-check.sh --repo . --version 9.9.9 2>&1)
_without=$(KOSMOS_RELEASE_BASE="file://$_site" KOSMOS_SITE_BASE="file://$_site" bash tools/kosmos-artifact-check.sh --repo . 2>&1)
rm -rf "$_site"
grep -q 'auditing 9.9.9, as --version asks (the prod pointer names 1.0.1)' <<<"$_with" && grep -q 'kosmos-9.9.9-arm64.tar.gz' <<<"$_with" && ! grep -q 'kosmos-1.0.1-arm64\|pointer names 9.9.9' <<<"$_with" && ok "--version 9.9.9 audits 9.9.9's tarball and names the pointer's 1.0.1 only as the pointer's" || bad "--version 9.9.9 did not audit 9.9.9 or mislabelled it: $(grep -E 'auditing|pointer names|NOT served' <<<"$_with")"
grep -q 'pointer names 1.0.1' <<<"$_without" && grep -q 'kosmos-1.0.1-arm64.tar.gz' <<<"$_without" && ok "CONTROL: with no --version the check audits the pointer's 1.0.1" || bad "CONTROL: with no --version the check did not take the pointer's version: $(grep -E 'auditing|pointer names|NOT served' <<<"$_without")"
[ "$FAILS" -eq 0 ] && echo "artifact check wired: all hold" || { echo "artifact check wired: $FAILS failed"; exit 1; }
