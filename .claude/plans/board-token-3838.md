# board-token-3838 (kosmos#3838, app half)

Josh's first remote visit (2026-09-25 17:13 CDT) drew "This board is not signed in": since #1946 the board refuses /api/ without its token, and the tunnel never presented it.

This half: engine/remote.js startChild passes the board token file's PATH (boardauth.tokenPath()) to kosmos-tunnel run as KOSMOS_BOARD_TOKEN_FILE in its environment. Not argv: the path is harmless but an older bundled tunnel refuses an unknown flag and would never connect; an unknown env var is ignored (then the board stays "not signed in", exactly as today, until the new tunnel ships).

The tunnel half (kosmos-relay board-token-3838) reads that file for each ADMITTED request, strips any visitor-supplied token header/cookie, and presents the real token to the board. Both halves are needed; a Kosmos cut must bundle a kosmos-tunnel built from that relay commit.

Test: remote.test.js "#3838: the tunnel is told where the board token file is, by environment, never argv". Control: without the env entry it fails "the tunnel was not told the board token file".
