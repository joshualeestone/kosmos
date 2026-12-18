# wnpool-0866: What's New for 0.8.66

Finished means: release/whats-new-pool.json holds the highlights a person notices from what merged since the 0.8.65 pin (a1510ec593), and web/whats-new.json is built from it by `tools/whats-new-pool.js build 0.8.66`, before Baron's freeze (about 08:00 CST 12-18).

Chosen (Josh 12-17 10:21, absolute simplification: short, only what a person notices):
- #11406 the account notice when an agent runs on another AI account (Mac only: the check reads tmux pane environments)
- #11396 a new agent with a deleted agent's name starts clean
- #11407 Grok and Gemini key accounts recover once the key is back (Windows only)
- #11460 adding a provider on a phone

Left out, and why: #10811 (held Claude Code, off by default); #11439 (Intel Mac installer message, never seen in the app); #11448 (Linux uninstall); #11428 (several Kosmoses on one computer, rare); #11444 (removes a block, nothing new to notice); #11462 (route and CLI only; its Settings half is #11463); iPhone-app changes (#11445, #11457, #11415, not in the desktop release); tests and CI.
Rank 1: #11463 (Add a new key in Settings), merged 05:24 CST 12-18 at 5a932f898b, added then. #10475 (merged 05:19) is iPhone-app only and left out.
