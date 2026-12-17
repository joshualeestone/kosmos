# bedrock-9760: a Kosmos agent on a company's own AWS Bedrock (Claude models, Mac), built dark

Card: kosmos#9760. Decided 12-17 00:4x CST (comment 7797432362): piece 1 of the 12-02 sizing (7364979076), AWS
profile only, Claude models, Mac first, off unless its switch is on. Nothing spends money: the first live Bedrock call
waits for Josh to name an AWS account.

## Shape (why a vendor row, not a new module)
The #7206 vendor accounts (engine/anthropiccompat.js) already carry everything around an account: the folder
convention ~/.kosmos-<vendor>-<label>, one switch marker per vendor, the provider menus, company policy, the org
rollup, delete/forget guards, the supervisor's unset-first launch. A Bedrock account is one more row there, of a
different KIND: it holds an AWS profile name and a region instead of a key, and its launch selects Bedrock instead
of pointing ANTHROPIC_BASE_URL somewhere.

- VENDORS gains `bedrock` with `kind: 'aws'` (every existing row is the default kind, 'key'): name "AWS Bedrock",
  models = Claude inference-profile ids Claude Code itself uses for Bedrock, regions = a fixed list, no baseUrl, no
  checkUrl, no keyPage.
- Account file (same name, kosmos-vendor.json, mode 600): `{ vendor: 'bedrock', model, profile, region }`. No secret
  in it at all. accountProblem/normalize/readAccount branch on kind: profile is an AWS profile name
  (letters, digits and . _ - @ / : + = , , 1..64; see round 5), region one of the list.
- launchEnv for kind 'aws': CLAUDE_CODE_USE_BEDROCK=1, AWS_PROFILE, AWS_REGION, ANTHROPIC_MODEL and the small, fast,
  default and subagent model ids, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1. No ANTHROPIC_BASE_URL, no token.
- LAUNCH_VARS (unset first) gains the AWS variables that pick an identity, a file, an address or a region (the
  list in engine/anthropiccompat.js is the record; a test keeps the supervisor's copy equal to it). The AWS ones are
  unset on a Bedrock launch only; the Bedrock switches are unset for every launch, so a key vendor's agent cannot be
  pushed onto Bedrock by an inherited variable (round 4).
- bin/agent-supervisor.sh: the vendor case matches `.kosmos-bedrock-?*` too; for a Bedrock account nothing is a
  launch secret (there is none), the pairs go in as -e, and the AWS variables join the unset list.
- The connection check (validateLive / checkLive) for kind 'aws' is LOCAL in this slice: the profile must be named in
  the person's ~/.aws/config or ~/.aws/credentials (read, never printed or copied). The live check
  (a signed read of what the account offers) needs AWS SigV4 and a real account; it is slice 1c, after Josh names one.
- Switch: marker `compat-bedrock-on`, off. Mac only, as every vendor row.

## Slices
- 1a (this branch first): engine row, account read/store, launch env, supervisor case, tests (a recording fake for
  the launch line; no AWS).
- 1b: the page: an "AWS Bedrock" account form (profile, region, model) beside the key form, and the menus.
- 1c (waits for Josh's AWS account): the live check and one measured run; then the switch can be considered.

## Rejected
- A separate module (engine/bedrockaccounts.js): every one of the 16 readers of anthropiccompat would need a second
  branch to see it, and missing one is the defect class #7206's 22-path survey found.
- Storing AWS access keys or a Bedrock API key: never. A profile name is not a secret; the AWS sign-in stays the
  person's own (`aws sso login`).
- Ergo (Codex) and the company console setting: later pieces, per the decision.

## Weakest premise
That the SSO profile path works for an agent Kosmos launched (launchd/tmux environment, SSO token cache, refresh
mid-session). Measured on 12-02 with a credentials-file profile only. If it fails, piece 1 needs a token-minting step.
Second: the exact Bedrock model ids. They are read from the installed Claude Code, not from a live AWS account.

## Checks
- Every existing vendor test stays green (anthropiccompat-7206, create.compat-7206, the supervisor launch tests).
- New tests: the row's account problems; readAccount kinds; launchEnv for bedrock (exact env, no token, no base URL);
  LAUNCH_VARS includes every AWS variable; the supervisor launch line for a bedrock folder (fake runner records env):
  CLAUDE_CODE_USE_BEDROCK=1 and AWS_PROFILE set, an inherited AWS_ACCESS_KEY_ID removed (control: a key vendor's line
  also removes it); switch off refuses with the not-yet sentence.

## As built (1a, 12-17)
- The supervisor now declares EVERY launch variable in its unset list and drops, per launch, the ones the account
  sets: `env -u` runs inside the pane after tmux's -e pairs, so a static list would have removed
  CLAUDE_CODE_USE_BEDROCK and AWS_PROFILE again. A launch-env pair the supervisor does not know now refuses the launch
  instead of being dropped silently. Perturbation: without the per-launch filter, 3 supervisor tests go red.
- The supervisor removes the AWS_* names on a Bedrock launch only (round 4): a key vendor's agent keeps the AWS
  settings its own tools were given, as before; CLAUDE_CODE_USE_BEDROCK and the other Bedrock switches are removed for
  every launch. AWS_CA_BUNDLE is never removed (a company TLS proxy). A Bedrock agent can use its profile for any AWS
  call the profile allows: 1b's form asks for a profile limited to Bedrock.
- The page is untouched: /api/accounts/compat lists only key-kind vendors, listLive (the account list) leaves out AWS-kind rows, so even with compat-bedrock-on the page
  never offers its key form for Bedrock; the #6233 menu-words test exempts bedrock by name, and the exemption goes red
  the moment a menu row appears (1b removes it).
- The add route refuses an AWS-kind vendor even with its switch on (round 1): it takes keys only, and 1b brings the
  profile form and its route together.
- Engine tables that name every vendor: the org rollup's provider list knows bedrock (round 6 moved the model line,
  engine/clilists.js, to 1b); the account-move chat word (engine/accountmove.js moveChatWord) does NOT yet, because a test pins that map
  to the page's keyed-provider set (ACCT_KEYED_ROUTE), and the page gains Bedrock only in 1b. 1b adds it to both.
- The board's known-secrets collector skips a vendor account with no key (round 2: a Bedrock folder made it throw,
  and the caught throw turned off masking by value for every secret).
- Model defaults for a Bedrock agent: Sonnet, Opus and Haiku ids from the row; the small, fast model is Haiku.
- Tests: 66 in the four vendor files, 352 in the eleven other files that name the touched code; all pass.
- Round 5: Claude Code 2.1.351's other provider switches (Mantle, Anthropic-on-AWS, gateway, Google Cloud) and their
  addresses and keys are launch variables too, removed for every launch. Profile names may carry @ / : + = , (SSO).
- Round 6: the card model line (engine/clilists.js) gets its Bedrock words in 1b, together with the page's own modelLine
  and a row in engine/clilists.modelline-8665.test.js, so the two copies never differ. Removing an account names an
  'AWS profile setting', not a key.
- Round 7: a launch pair the supervisor does not know stops the launch (tested with a node that adds one, and a
  control). The org rollup shows a Bedrock agent with no model until 1b (MODEL_ID). With the switch on, engine and API
  paths that read list() (create.js setVendorAccount) can reach a Bedrock account; only the page cannot.
- Round 8 (the last under the 8-round cap; no BLOCKER) found two sentences that are wrong for Bedrock and are reachable
  only with the switch on, which stays off until 1b. Both are 1b work, with the menus and moveChatWord:
  (1) engine/accountproblem.js says a Bedrock agent's "key is no longer accepted" and points at Check now; it needs
  an aws arm that says the AWS sign-in (for SSO, `aws sso login`) and that Check now cannot settle it.
  (2) create.js setVendorAccount can move an agent between two Bedrock accounts, and moveChatWord, with no bedrock
  entry, says everything comes with it; 1b adds the entry, or refuses aws moves until then.
