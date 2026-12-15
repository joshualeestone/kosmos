# edgeguard-11185: a weekly real-Edge check that the downloads hub stays shut (kosmos#11185)

## Finished looks like
A run on a GitHub-hosted Windows runner installs and starts the pinned browser server exactly as Kosmos does, downloads
one file, and is red when our launch file no longer keeps it to one tab (or the file does not land, or a close by index
does not return). A control run without our launch file must show the hub, so the check is red, never green, when it
cannot see the hub. It runs weekly; a scheduled red files a card or comments on the open one.

## The change
- tools/windows/edgehub-guard-11185.js: the check. Installs with agentbrowser.ensureInstalled into a scratch folder
  (AGENT_WORKFORCE_RUNNERS_DIR, so pinned checksums still apply), launches with agentbrowser.configFor and the
  edgeLaunchFor file, talks to the server as an agent's Claude does (MCP over stdio), based on #10970's reproduction.
  The verdict is a pure function (judge).
- tools.edgehub-guard-11185.test.js: the verdict for every red, the control, the parsing, and that the launch is
  configFor's with our file on one run only. Runs on every platform.
- .github/workflows/windows-edgehub-11185.yml: weekly, by hand, and on a PR that changes engine/agentbrowser.js,
  engine/runners.js, the check or the workflow.

## The card
Only a scheduled run touches a card. Red (cancelled too, since a job that hits its time limit ends cancelled) files one
or comments on the open one; green closes it. Only cards the Actions bot filed under that title are touched. A run by
hand never touches the card, so after a fix the card closes at the next Monday's green.
A PR that changes engine/agentbrowser.js runs the check by choice: a pin bump that brings the hub back should be red
there. If Edge ever drops the hub for good, those PRs stay red until the check changes.

## What the tests cannot reach
The Mac test covers the verdict, the settle loop, the parsing and the launch. Starting the server, the JSON-RPC calls
and the refusal are proven only by the hosted runs below; every code change to them was followed by one.

## Rejected
- A test file in the Windows test selection: it would run in every PR's Windows job, where an Edge update or an npm
  registry hiccup would stop every merge for something outside the PR.
- Reusing windows-rest's nightly card: it judges test files, and a file that tests for Windows is selected for the PR
  job too (tools/windows-tests.js speaksWindows), so it would land there anyway.
- The Windows box: the hosted runner is thrown away after the job and needs nobody.

## Weakest premise
That the hosted runner's Edge opens the downloads hub without our switch, as the Windows box's Edge 159 did. The control
says so on every run: if it ever stops, the job is red and says the check is unarmed.

## Measured on a hosted runner (12-15, image win25-vs2026 20261207.335.1, Edge 158.0.4370.61, server 0.0.82)
Run 49661684511, green: with our launch file one tab, the file landed, a second tab closed by index in 19 ms; without
it the hub tab opened (`- 1: [Downloads](edge://downloads-hub/)`), so the check is armed. Three earlier runs went red
for the script's own reasons, each fixed: the server writes the page snapshot to a file and names it; `browser_click`
takes `target`; and a refused tool call comes back as a result whose text opens "### Error", which the script now
treats as a failed run (it had read as a click that downloaded nothing).
