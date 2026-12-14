# androidsquash-10683: #10683's content as one commit (kosmos#8046)

Splinter, 12-14 11:58: the Android shell PR #10683 (Liu Kang, android-shell-8046 at
99d8df61596aa225ef1a7c33e0d7344a29430720, 18 of 18 checks green) cannot be rebase-merged by the pool: 884 commits, 62 of them
merges. Make one squashed commit of its content on current main, prove its tree equals
`git merge-tree --write-tree origin/main 99d8df6159`, and open a new PR crediting Liu Kang. No new content review:
the content is the content #10683's 9-round challenge loop reviewed.

## What this branch is
- Commit 4d22130ab4: `git merge --squash 99d8df6159` on main 6b0db6a659, nothing else. Its tree is
  86e0c0ea325e5e8ce1085e0e3d74b5fa937a525b, the tree `git merge-tree --write-tree 6b0db6a659 99d8df6159` prints (rc 0).
- This plan file, and the challenge-loop proof, are the only additions; neither is app content.
- No RECORD_AUDIO permission in the app: the only file in the tree naming it is this plan (Dictation, #10460, waits on a product
  decision). Check with `git grep -il record_audio HEAD -- ':!.claude/plans/'`, which must print nothing.

## Review scope (Splinter 12:00)
One blind round checks only that the squash is faithful: the tree equals the reviewed head merged onto main, no
RECORD_AUDIO permission, and nothing in the diff that #10683 did not carry (apart from this plan and the proof). The content
review is #10683's own: 9 rounds of 5 blind reviewers, recorded on that PR.
