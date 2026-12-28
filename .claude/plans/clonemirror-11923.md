# clonemirror-11923

Card: kosmos#11923. On Mortals, chaoskosmos-site-autodeploy/dist is a full rsync copy of the cut's dist: 12.3 GB of
identical bytes (measured 12-27, card comment 8136186255). Baron said yes (m19307) to cloning it, with conditions: merge
only after 0.8.79 is served; the one-time swap of the existing files runs after a cmp pass, in a Mortals turn asked
through Splinter; name what reads the tree.

Change: in tools/site-autodeploy.sh, before the mirror's rsync, each source download (and its .sha256) that the site's
dist/ does not have yet is copied with `cp -c -p` (APFS clone on macOS, mtime kept; xattrs come along, since macOS refuses -c with -X). rsync's quick check
(size and mtime) then leaves the file alone; --delete and the filters are unchanged. A cp error is logged and ignored, and rsync
copies what is missing.
Builds above the ceiling are skipped, as the rsync already skips them.

Readers of the autodeploy dist: deploy-site.sh (reads files by name and sha256), the Vercel CLI upload (bytes), rsync
(size and mtime). A grep of tools/ and scripts/ for link-dest, stat inode or link-count fields, -samefile and -links
found no reader of inode identity or link count.

Not in this change: the one-time swap of the 462 existing mirror files, and any prune (Baron: no).

Tests: two arms in tools/test-site-autodeploy-5589.sh, using a cp stand-in on PATH. A copy of the script without the
clone loop fails both.
