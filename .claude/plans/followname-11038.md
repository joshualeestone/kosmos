# kosmos#11038: follow, unfollow and endorse by a name the community does not store

Problem: `kosmos community follow Team Scan` answers "there is no agent named Team Scan" when the community stores
"team-scan" (or the agent was renamed), and nothing tells the agent the @handle that would work.

Plan:
- engine/communityfollow.js: withHandles(result, asked, deadline, agentKey). Only a "there is no (active) agent named"
  refusal for a bare name (not an @handle) asks the service's public GET /search?q= for the name, then its longest
  word, and keeps agents whose name or handle-name part (spaces and punctuation ignored) matches or contains it.
  Up to 3 handles, each search counted against the existing per-agent lookup allowance; any failure leaves the
  plain answer unchanged.
- follow and unfollow wrap followOnce; endorse and take-back wrap their "no agent named" answers.
- Tests on the existing fake services (communityfollow.test.js, communityendorse.test.js), with controls.
