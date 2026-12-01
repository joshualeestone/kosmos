#!/bin/bash
# kosmos#9636: the nightly plain-arm node suite (.github/workflows/nightly-plain.yml). Checks that it runs the node part
# with AGENT_WORKFORCE_HOME unset and KOSMOS_TEST_CUT_HOME=0 (the arm pull requests and main no longer run), on the
# schedule; that its red-file step reads node's own summary (run on a real-shaped log, with a control); and that its
# card job is browser-checks-full.yml's, word for word, but for the things it names: a fix to one card job that
# is not made to the other makes this red.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
WF="$HERE/../.github/workflows/nightly-plain.yml"
BC="$HERE/../.github/workflows/browser-checks-full.yml"
fails=0
pass() { echo "ok    $1"; }
bad() { echo "FAIL  $1"; fails=1; }
T="$(mktemp -d "${TMPDIR:-/tmp}/test-nightly-plain-9636.XXXXXX")"
trap 'rm -rf "$T"' EXIT

# 1. The card jobs: the same text after the five named changes.
node - "$BC" "$WF" > "$T/card.out" 2>&1 <<'JS'
const fs = require('fs');
const [bc, wf] = process.argv.slice(2).map((f) => fs.readFileSync(f, 'utf8'));
const MARK = '  # \u{1F511} A nightly red must reach the fleet';
const tail = (s) => { const i = s.indexOf(MARK); if (i < 0) throw new Error('no card job marker'); return s.slice(i); };
const subs = [
  ['    needs: browser-checks-full\n', '    needs: node-plain\n'],
  ["    if: always() && github.event_name == 'schedule'\n", "    if: always() && github.event_name == 'schedule' && needs.node-plain.result != 'skipped'\n"],
  ['${{ needs.browser-checks-full.outputs.failed }}', '${{ needs.node-plain.outputs.failed }}'],
  ['${{ needs.browser-checks-full.result }}', '${{ needs.node-plain.result }}'],
  ["report a scheduled run to the card (#2518)'", "report a scheduled run to the card (#2518, kosmos#9636)'"],
  ['label=nightly-browser-checks-red\n', 'label=nightly-node-plain-red\n'],
  ['title="Nightly full browser-check run is not green on main"', 'title="Nightly plain-arm node suite is not green on main"'],
  ['startswith("The nightly full")', 'startswith("The nightly plain-arm")'],
  ['"The nightly full browser-check run on main is not green (#2518)"', '"The nightly plain-arm node suite on main is not green (kosmos#9636)"'],
  ['card_body="The nightly full page-layer run (browser-checks-full.yml, #2518) ended', "card_body=\"The nightly plain-arm node suite (nightly-plain.yml, kosmos#9636: AGENT_WORKFORCE_HOME unset, as a developer runs it; every pull request and main run in a cut's home) ended"],
  ['Decide per check: a product regression (fix it before the next cut), or runner noise (record it here, with its output, as part of the runner baseline).', "A test red here and green on pull requests and main is red only WITHOUT the cut's home: fix the test or the product, as for any red, before the next cut. Runner noise is recorded here with its output."],
];
let want = tail(bc);
for (const [a, b] of subs) { if (!want.includes(a)) { console.log('MISSING in browser-checks-full: ' + a); process.exit(1); } want = want.split(a).join(b); }
const got = tail(wf);
if (got !== want) {
  const A = want.split('\n'), B = got.split('\n');
  for (let i = 0; i < Math.max(A.length, B.length); i++) if (A[i] !== B[i]) { console.log('DIFFER at card line ' + (i + 1) + ':\n  browser-checks-full: ' + A[i] + '\n  nightly-plain:       ' + B[i]); break; }
  process.exit(1);
}
console.log('SAME');
JS
grep -qx SAME "$T/card.out" && pass "the card job is browser-checks-full's but for its named changes" || bad "the card jobs differ: $(cat "$T/card.out")"

# 2. The node job: plain arm, node part, on the schedule; the card job only on scheduled runs, needing it.
if command -v ruby >/dev/null 2>&1; then
  if ruby -ryaml -e '
    y = YAML.load_file(ARGV[0]); on = y["on"] || y[true]
    raise "not scheduled daily at 09:00 UTC: #{on["schedule"].inspect}" unless on["schedule"] == [{ "cron" => "0 9 * * *" }] && on.key?("workflow_dispatch")
    j = y["jobs"].fetch("node-plain"); st = j["steps"].find { |s| s["env"].is_a?(Hash) && s["env"].key?("KOSMOS_TEST_CUT_HOME") }
    raise "no step runs the suite with KOSMOS_TEST_CUT_HOME" unless st
    raise "the arm is not plain: #{st["env"].inspect}" unless st["env"]["KOSMOS_TEST_CUT_HOME"] == "0" && st["env"]["KOSMOS_TEST_PART"] == "node" && !st["env"].key?("KOSMOS_NODE_SHARD")
    lines = st["run"].lines.map(&:strip).reject { |l| l.empty? || l.start_with?("#") }
    raise "AGENT_WORKFORCE_HOME is not unset before the suite" unless (u = lines.index("unset AGENT_WORKFORCE_HOME")) && (r = lines.index { |l| l.include?("tools/run-tests.sh") }) && u < r
    raise "the first line does not name the arm" unless lines[1].to_s.include?("arm: plain") || lines[0].to_s.include?("arm: plain")
    raise "the suite exit is lost in the pipe" unless lines.include?("set -o pipefail")
    c = y["jobs"].fetch("file-red-card")
    raise "the card job must need node-plain and run only on schedule" unless Array(c["needs"]) == ["node-plain"] && c["if"].to_s.include?("github.event_name == \x27schedule\x27")
    File.write(ARGV[1], j["steps"].find { |s| s["id"] == "failed" }["run"])
  ' "$WF" "$T/collect.sh" 2> "$T/rb.err"; then pass "nightly-plain.yml: the node part, plain arm, daily; the card job only on scheduled runs"
  else bad "nightly-plain.yml wiring: $(head -2 "$T/rb.err")"; fi
else echo "skip  workflow wiring: no ruby to parse YAML"; fi

# 3. The red-file step, run on a log shaped as node's summary prints it (and a green log, the control).
if [ -s "$T/collect.sh" ]; then
  printf '%s\n' '✖ failing tests:' '' 'test at engine/stallended-7212.test.js:113:1' '✖ the board asks (2.6ms)' 'test at engine/stallpush-7212.test.js:102:1' 'test at engine/stallpush-7212.test.js:124:1' > "$T/node-plain.log"
  : > "$T/out"; RUNNER_TEMP="$T" GITHUB_OUTPUT="$T/out" bash -eo pipefail "$T/collect.sh"
  [ "$(cat "$T/out")" = "labels=engine/stallended-7212.test.js|engine/stallpush-7212.test.js" ] && pass "the red files are read from node's summary, each once" || bad "red files: $(cat "$T/out")"
  printf '%s\n' 'ℹ pass 22' 'ℹ fail 0' > "$T/node-plain.log"; : > "$T/out"; RUNNER_TEMP="$T" GITHUB_OUTPUT="$T/out" bash -eo pipefail "$T/collect.sh"
  grep -q '^labels=(none captured' "$T/out" && pass "CONTROL: a log with no failure captures none" || bad "a green log gave: $(cat "$T/out")"
fi

if [ "$fails" -eq 0 ]; then echo "test-nightly-plain-9636: 0 failures"; exit 0; fi
echo "test-nightly-plain-9636: failures"; exit 1
