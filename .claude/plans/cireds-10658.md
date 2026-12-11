# cireds-10658: the two random CI reds of 2026-12-10 (kosmos#10658, kosmos#10478's test)

## Why
PR #10712's run 48697440119 was red on two Linux jobs that its change did not touch, and any PR could meet both.
1. node linux 3/3: the hosted runner (image 20261207.23.1) started with a 0-byte /etc/apt/sources.list.d/ubuntu.sources,
   so `apt-get update` succeeded from Microsoft's source alone and zsh had no installation candidate. #10660's
   diagnostic printed this; it replaces that card's earlier guesses (not the index, not the image's package set).
2. node linux 1/3: "#10478: the limits" set bash's SECONDS to 2699 under a limit of 2700. It ticks while the block runs.
   Measured on this Mac: 6 of 150 runs red at 2699, 0 of 150 at 2670.

## Decision
- tools/ci-ubuntu-sources.sh writes the standard Ubuntu source when a runner has none, and does nothing otherwise. The five
  workflows that install Ubuntu packages call it first.
- The clock check gets 30 seconds of room. The 2700 case still holds the cutoff.

## Proof on a hosted runner
Run 48701189135, a throwaway branch now deleted: source emptied, zsh "has no installation candidate" (the control); script
run; zsh 5.9 and tmux 3.6 installed. On the same runner before that, the script left a healthy file byte-identical.
That run used the script's first version (main and universe); restricted, multiverse and backports were added after, copied
from that healthy file.

## Rejected
- Waiting for GitHub to fix the image (the card's 12-17 recheck): every PR tonight could meet it.
- Moving the node shares to ubuntu-24.04: their tests depend on 26.04 (#10660's run).
- Skipping zsh: its tests would silently not run.

## Left
- The shell shards stay on ubuntu-24.04. Moving them back is the card's 12-17 recheck, now likely to pass.
- arm64 runners would need another archive. None is used.

## Weakest premise
That the empty file is the only shape of this fault. If it comes back in another shape, the diagnostic prints it.
