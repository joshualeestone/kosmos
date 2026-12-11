#!/bin/bash
# kosmos#7348, kosmos#8058: copy a UI run's design shots out of its result bundle, so a person can look at a screen
# without a simulator on a fleet Mac (CI's hosted Mac takes the picture; the ios workflow uploads this folder).
#
#   ios/tools/export-design-shots.sh <result.xcresult> <out-folder> [name-prefix]
#
# A design shot is a screenshot a UI test kept (XCTAttachment, lifetime keepAlways) under a name that starts with
# "design-shot-" (the default prefix). Each is copied to <out-folder>/<its name>.png; a name already in the folder gets -2, -3.
# Prints one line saying how many it copied (and, on stderr, one for each design shot it had to skip), and exits 0 whenever the bundle could be read, with none too. Otherwise it
# says why: 2 for a wrong call, 1 for anything else that stopped it. Sample data only: these tests run on the
# sample board, with no account and no real messages.
set -u
result="${1:-}"; out="${2:-}"; prefix="${3:-design-shot-}"
[ -n "$result" ] && [ -n "$out" ] || { echo "export-design-shots: usage: <result.xcresult> <out-folder> [name-prefix]" >&2; exit 2; }
[ -d "$result" ] || { echo "export-design-shots: no result bundle at $result" >&2; exit 1; }
tmp="$(mktemp -d "${TMPDIR:-/tmp}/design-shots.XXXXXX")" || { echo "export-design-shots: no temp folder" >&2; exit 1; }
trap 'rm -rf "${tmp:?}"' EXIT   # the export holds every kept attachment of the run: never left behind, on any exit
py="$(command -v python3 || echo /usr/bin/python3)"
if ! xcrun xcresulttool export attachments --path "$result" --output-path "$tmp" > "$tmp/export.log" 2>&1; then
  echo "export-design-shots: xcresulttool could not export from $result: $(tail -1 "$tmp/export.log")" >&2
  exit 1
fi
[ -f "$tmp/manifest.json" ] || { echo "export-design-shots: the export wrote no manifest.json" >&2; exit 1; }
mkdir -p "$out" || { echo "export-design-shots: could not make $out" >&2; exit 1; }
# The manifest: a list of tests, each with "attachments": [{ exportedFileName, suggestedHumanReadableName }]. Xcode writes
# the kept name as "<name>_<n>_<UUID>.png"; the name alone is what the test gave it.
n="$("$py" - "$tmp" "$out" "$prefix" <<'PY'
import json, os, re, shutil, sys
tmp, out, prefix = sys.argv[1:4]
copied = 0
for test in json.load(open(os.path.join(tmp, "manifest.json"))):
    for a in (test.get("attachments") or []):
        said = a.get("suggestedHumanReadableName") or ""
        src = os.path.join(tmp, a.get("exportedFileName") or "")
        if not said.startswith(prefix):
            continue
        if not said.lower().endswith(".png") or not os.path.isfile(src):
            print("export-design-shots: skipped %s (not a .png, or its file is not in the export)" % said, file=sys.stderr)
            continue
        name = re.sub(r"(_\d+_[0-9A-Fa-f-]{36})?\.png$", "", said, flags=re.I)
        name = re.sub(r"[^A-Za-z0-9._-]", "-", name) or "shot"
        # A name already in the folder (kept twice, or by an earlier bundle of the same run) gets -2, -3.
        base, k = name, 1
        while os.path.exists(os.path.join(out, name + ".png")):
            k += 1
            name = "%s-%d" % (base, k)
        shutil.copyfile(src, os.path.join(out, name + ".png"))
        copied += 1
print(copied)
PY
)" || { echo "export-design-shots: could not copy the shots out (the reason is above)" >&2; exit 1; }
echo "design shots: $n copied to $out (names starting \"$prefix\")"
exit 0
