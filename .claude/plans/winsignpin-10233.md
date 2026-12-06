# winsignpin-10233 (kosmos#10233)

## Measured first (12-06, the 0.8.50 release)
0.8.50 was cut from a pin behind main (6c0ffd51e069), so its app commit is the pin plus one version commit
(cb0ea13b4d32), which can never be on main. `tools/win-manifest-sign.js` refused it at rule 2 ("is not on the
remote's main") and Windows 0.8.50 was signed by hand around the command.

## In this branch
- `commitRefusal` accepts one more shape: one parent, the parent on the remote's main, one raw tree record
  (package.json, mode 100644 both sides), the two blobs differing as bytes in exactly one "version" line, both valid
  UTF-8 JSON, and the top-level version moving to the signed version. The caller still first requires the commit the
  Mac release's signed manifest names.
- Every git call in the command shares one environment and one set of leading arguments: replace refs off, the
  commit-graph cache not consulted, variables that point git elsewhere dropped. A checkout with a grafts file is refused.
- The signing log line says which arm accepted. RELEASING.md names the exception and the tag to fetch.

## Rejected
- Accepting any descendant of a main commit whose diff "looks small": the rule is one line, read as bytes.
- Fetching the archive tag from the command: nothing in the repository creates that tag yet (kosmos#10232).

## Weakest premise
That the caller's check (the commit equals the Mac manifest's) plus this shape is enough. It is NOT a defence against
someone who can write the signing checkout's .git or choose the signer's environment; the code comment says so. The
read of the commit's files still follows .gitattributes, as before.

## What would change my mind
A pinned cut that needs more than the version line changed (then the cut, not this rule, must change), or a push-only
path to a commit this accepts that is not a pure version commit.
