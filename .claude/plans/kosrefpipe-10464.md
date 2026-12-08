# kosmos#10464: two kosmos command shapes the #10454 refusal notice did not read

Stacked on kosrefused-10454 (PR #10465); its PR opens after #10465 merges.

## Changes (engine/kosmosrefused.js)
1. pipedToFilters: a redirection to a file descriptor or /dev/null inside a filter stage (`| head -n 5 2>&1`,
   `| wc -l >/dev/null`) is taken out before the check. A redirection to a file is still not read.
2. commandPart: a heredoc's first line may continue into a pipe (`kosmos post --stdin r <<'E' | head`); what follows
   the pipe is judged by kosmosCallOf's filter rule, so `| jq`, `| sh`, `; rm` and `||` are still not read.

Not changed: a value-taking option before the subcommand (kosmos has none today).

## Tests
engine/kosmosrefused-10464.test.js: both shapes read; controls (a file redirect with and without a space, grep, sh,
jq, a chained heredoc line, ||) still not read; a refused heredoc-and-pipe in a transcript is one refusal keyed post.
Mutants: no fd strip, no >/dev/null form, no heredoc pipe, any file redirect stripped: each reds a test.
