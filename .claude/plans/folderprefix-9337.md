# folderprefix-9337: the account folder is one spelling only as a whole path segment (kosmos#9337)

Stacked on tildehook-9273 (#9273): same two key builders. Its PR opens after #9273 merges.

## Bug
engine/accountcarry.js compares two accounts' hooks after replacing the account folder and the home in each argument
with <CFG> and <HOME>, by plain substring split. The folder matched inside a longer name: in account .claude-p,
~/.claude-pq/state became <CFG>q/state, and so did ${CLAUDE_CONFIG_DIR}q/state in account .claude-q. Two different
files read as the same hook, so a real loss read as no loss (every host). Found by #9273's review round 5.

## Change
swapWhole(s, from, to): replaces `from` only where a separator ("/" or "\") or the end of the word follows, with `from`
regex-escaped. Both key builders (one, oneX) use it for the folder, then the home. Hook words are already split on
whitespace, so the end of the string is the end of a word.

## Test
engine/accountcarry-8048.test.js review 6: accounts .claude-p and .claude-q, hooks `echo ~/.claude-pq/state` and
`echo ${CLAUDE_CONFIG_DIR}q/state`, must be a loss. Against the base branch it reads [] (red on macOS too).

## Weakest premise
That a folder is only ever named as a whole segment in a hook argument; a hook that builds a path by gluing text onto
the folder name ($CLAUDE_CONFIG_DIR-old) now reads that text as not the folder, which is a false loss (safe direction).
