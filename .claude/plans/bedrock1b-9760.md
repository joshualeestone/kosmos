# bedrock1b-9760: AWS Bedrock on the page, still behind its own switch (kosmos#9760 piece 1b)

Stacked on bedrock-9760 (piece 1a, PR #11355). Rebase onto main once 1a merges.

## What 1a left for 1b (from its plan and #9760)

1. The page form, the menus, ACCT_KEYED_ROUTE, and engine/accountmove.js moveChatWord together (a test pins the map
   to the page's keyed set).
2. The model line words: the page modelLine, engine/clilists.js cardModelLine, and a row in
   engine/clilists.modelline-8665.test.js. orgrollup MODEL_ID gets a Bedrock id shape.
3. engine/accountproblem.js: an aws arm. A failed Bedrock sign-in is an AWS sign-in (for SSO, `aws sso login`),
   not a key, and Check now cannot settle it (the local check never says connected).
4. Remove the #6233 NOT_ON_PAGE_YET exemption for bedrock (it goes red once the menu row exists, by design).
5. Let GET /api/accounts/compat and listLive list aws rows, and let POST take one.

## The shape, following the Kimi addition (kosmos#9793, 631f3e4fb2) file by file

- engine/anthropiccompat.js: GET list and listLive include aws rows (each carries `kind`). Nothing else.
- server.js POST /api/accounts/compat: for kind 'aws' build `{ vendor, model: tiers.sonnet, profile, region }` from
  body.profile and body.region (no key read at all). accountProblem already validates both. The live check is the
  local one: NONE (no such profile in ~/.aws) refuses, UNKNOWN stores with "not checked" words. The delete route's
  "AWS profile setting" word is already in 1a.
- web/index.html:
  - COMPAT_PAGE gains `bedrock` with `kind: 'aws'`, name 'AWS Bedrock'. COMPAT_ON_FOR gains bedrock. The four
    hard-coded vendor lists (the `which === 'deepseek' || ...` chains, the keyed-provider regexes, the
    claudeSide/vendor helpers) gain bedrock; where the line is long, turn the chain into one `COMPAT_IDS` lookup.
  - The form: when the picked vendor's kind is aws, the key field and its Show button are hidden. In their place go
    two fields: "AWS profile name" (text, the same characters accountProblem allows) and "Region" (a select of the
    row's regions, from GET). Help line: Kosmos never sees an AWS key. Agents use the named profile from this Mac's
    AWS files. Use a profile limited to Bedrock, because the agent can use anything the profile allows. For an SSO
    profile, sign in first with `aws sso login --profile <name>` in Terminal.
  - Menus: a `bedrock` option ("AWS Bedrock · coming soon" while off) in the same four menus Kimi has, the
    provider tile, PROVIDER_ORDER, the provider name maps, runsOnWord, RUNNER '' (Claude Code), the setup guide map.
  - modelLine: `AWS Bedrock` plus the model's name, never the raw inference profile id. Built: status.js
    modelDisplayName reads us.anthropic.claude-sonnet-5-5 (and a -v1:0 suffix) as "Claude Sonnet 5.5", so the line
    reads "AWS Bedrock Claude Sonnet 5.5"; a raw id the name table does not know shows without its geography and
    'anthropic.' prefix. Changed from "the tier word" in review: the full name says the version too.
- engine/clilists.js and its test row: the same words as the page.
- engine/accountmove.js: bedrock gets the vendor word (its sessions stay in its own folder, like DeepSeek's).
- engine/orgrollup.js: MODEL_ID accepts the `us.anthropic.claude-` prefix.
- engine/accountproblem.js: the aws arm.
- engine/connectionsguide.js, ios/Kosmos (AgentInfoLogic, ModelsLogic): bedrock as Kimi was added, so the CLI
  guide and the iPhone app name it.
- Browser checks: docs/browser-checks/render-glm-add-7206.js gains a Bedrock arm (the key field hidden, profile and
  region shown, the POST body carries no key); render-create-form.js lists it.
- Design shots for Mona Lisa (/design-shots): the Add a provider form with Bedrock picked, light and dark, desktop and
  phone.

## Still dark

The switch (compat-bedrock-on) stays off by default. 1b makes it usable when on. Turning it on for a person is the
release call after 1c (a real call on an AWS account Josh names).

## Weakest premise

That a person who uses SSO profiles understands "sign in first in Terminal". If they do not, the agent fails on its
first call with Claude Code's own AWS error. The accountproblem arm says what to do, but only after a failure. 1c
measures this on a real account.

## Rejected

- Reading ~/.aws/config to offer the profile names as a menu. That reads more of the person's files than the section
  names we already read, and a menu built from it shows every profile, including ones not meant for Bedrock. A typed
  name, checked against the section names, is enough.
- A live AWS call at add time. That needs a signed request; it is 1c.
