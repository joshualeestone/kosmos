# folderprefix-9337: the account folder is one spelling only as a whole path segment (kosmos#9337)

Stacked on tildehook-9273 (#9273): same two key builders. Its PR opens after #9273 merges.

## Bug
engine/accountcarry.js compares two accounts' hooks after replacing the account folder and the home in each argument
with <CFG> and <HOME>, by plain substring split. The folder matched inside a longer name: in account .claude-p,
~/.claude-pq/state became <CFG>q/state, and so did ${CLAUDE_CONFIG_DIR}q/state in account .claude-q. Two different
files read as the same hook, so a real loss read as no loss (every host). Found by #9273's review round 5.

## Change
swapWhole(s, from, to): replaces `from` (regex-escaped) only where what follows ends the path name: the end of the word,
a separator, a quote, a space, or shell punctuation (: ; , | & < > ( ) { } =). Review round 3: a "not a name character"
rule listing only letters, digits, "_", "." and "-" still let "+", "@" or any other name character through, the unsafe
direction; the rule now names what may follow, not what may not. Review round 1: my first version required a separator or the word's end after it, which made
identical ordinary hooks such as `echo "$CLAUDE_CONFIG_DIR"/state` read as a loss (the inner quote follows the folder). Both key builders (one, oneX) use it for the folder, then the home.

## Test
engine/accountcarry-8048.test.js review 6: accounts .claude-p and .claude-q, hooks `echo ~/.claude-pq/state` and
`echo ${CLAUDE_CONFIG_DIR}q/state`, must be a loss. Against the base branch it reads [] (red on macOS too).

Intended side effect: the default account `.claude` no longer matches inside `.claude.json`, so `echo ~/.claude.json`
in the default account against the same in another account now reads as one hook (it read as a loss on the base).

## Weakest premise
That a folder-name character after the folder means a longer name. A hook that glues one onto the folder
($CLAUDE_CONFIG_DIR-old, $CLAUDE_CONFIG_DIR.bak) now reads as not the folder, which is a false loss (the safe
direction). A quote, ":", "," or a separator after it still counts as the folder (a CONTROL arm pins the quoted form).
