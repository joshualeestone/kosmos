# claimlock-9553: an agent's claim to start the board holds on Ubuntu 26.04 (kosmos#9553)

**Done means:** `install/kosmos`'s claim lock has one winner under a `mkdir` that answers success for a folder already there; main has
more (seen: 3 of 8).

**Decided:** the lock is a file made by noclobber, as the claim itself already is. An older CLI's lock (a folder) still blocks it,
and an old one of either kind is cleared.

**Rejected:** a file inside the folder, as #9362 (nothing here needs a folder: no pid is kept in it).

**Weakest premise:** that noclobber is exclusive in KOSMOS_HOME (measured on local disks only).

**Not here:** tools' own locks (queued-heavy, site-autodeploy, tunnel-handshake-gate): the fleet's Macs, not a person's computer.
