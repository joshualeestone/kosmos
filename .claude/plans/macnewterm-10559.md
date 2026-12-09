# macnewterm-10559: a new Terminal finds kosmos after a first Mac install (kosmos#10559)

## Finished looks like
A dispatch-only workflow installs the SERVED Mac build on a GitHub macOS runner as a stock account (login shell zsh, bare PATH) and fails unless a login zsh and an interactive login zsh, started from a bare environment, find kosmos at the served version; and fails if they still find it with the installer's ~/.zprofile line taken out (the control). One green run on staging, its output read.

## Steps
1. New workflow mac-first-install-newterm-10559.yml, modelled on linux-family-install-7281.yml.
2. One measured run (Pete's go, 22:07 CST 12-08): run 48225995637, green, started through a temporary push trigger because a new workflow cannot be dispatched before it is on main; the trigger is reverted, and the file is byte-identical to the reviewed one.
3. Blind review to convergence.

## Out of scope
Running it at every release (it can join the staging checklist later). The .pkg route, which runs the same setup.sh.
