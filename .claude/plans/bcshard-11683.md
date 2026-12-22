# bcshard-11683: the Linux browser-checks job in shards

Card: kosmos#11683. A pull request whose diff selects nearly every browser check cannot finish the Linux
`browser-checks` job inside its 150-minute limit (#11653: 353 of 353 selected, cancelled at 143 minutes with about 300
started). The limit has been raised 60, 120, 150 as the layer grew.

## The call: shards, not a higher limit

A higher limit only moves the ceiling, and the layer keeps growing (338 checks on 12-01, 353 on 12-21). Shards keep each
job's share bounded however many checks exist. Rejected: a higher limit for near-whole selections only (cheaper, but it
fails again at the next growth step, and a 4-hour job holds a runner and a person's PR that long).

## Change

1. **The split.** `tools/bc-shard.js` takes the select job's Linux list and a target size and prints the shards as a JSON
   matrix: count = ceil(checks / 100), at most 6; checks dealt round-robin in sorted order, so neighbouring checks of one
   family (the many render-* checks) spread across shards instead of piling into one. A list of 100 or fewer stays one
   shard, so most page PRs select under 100 checks and run one shard; one near today's 111 runs two and pays at most one extra setup.
   An empty list is refused, as today.
2. **The select job** emits `linux_shards` (the matrix JSON) beside `linux`.
3. **`browser-checks-shard`**: today's Linux job as a matrix over `linux_shards`, each shard with its own share in
   `KOSMOS_BC_CI_ALLOWLIST` and the 150-minute limit it has today (each share is a third or less of today's worst case).
4. **`browser-checks`**: a small job with the old name that needs every shard and fails unless all succeeded, so
   whatever reads the check by name (the merge pool, people) sees one verdict as before. It also fails when select
   failed, as the Linux job does today (kosmos#9889).
5. **tools/test-browser-checks-workflow.sh** and a test for bc-shard.js: the split's sizes and balance, every check in
   exactly one shard, an empty list refused, and the workflow's wiring (the aggregate needs the shards, the shards read
   the matrix).

## Weakest premise

That each shard repays its setup (Playwright, apt packages, about 6 to 10 minutes). With 100 per shard the worst case is
4 shards for 353 checks, about 40 minutes each instead of 143. The first PR run measures it; the size is one constant.
