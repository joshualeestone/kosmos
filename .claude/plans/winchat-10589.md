# winchat-10589: Windows agents launch with the chat plugin decided for them (kosmos#10589)

## Problem
engine/win32launch.js launched each Windows Claude agent with only the shared permission settings file and no
DISCORD_STATE_DIR. A Discord chat plugin turned on in the person's Claude account then ran on the account's default
chat folder, which is another bot's. #10574 (kosmos#10565) fixed this on Mac and Linux only.

## Change (stacked on #10574's chatstate-10565, which adds engine/agentchat.js)
- win32supervisor.main: spec.agentChat = () => agentchat.launchFor({ session: spec.name }), asked per launch. No home
  is passed, so the own-bot arm is never taken: the plugin is OFF and DISCORD_STATE_DIR is Kosmos's empty chat folder.
- win32launch.chatFor (Claude only, never throws): at launch() and launchStreaming(), its settings file stands in for
  the permission file (it carries the same PermissionRequest hook plus the plugin key) and its paneState becomes
  DISCORD_STATE_DIR in childEnv, replacing an inherited value.
- A test seam that injects only agentPermission gets no chat step (writes nothing new).

## Rejected
- The own-bot arm on Windows: no Windows agent has its own bot, and the streaming launch has no --channels delivery.
- Deleting an inherited DISCORD_STATE_DIR when no chat step ran: that is the fallback to the default folder.

## Verification
engine/win32launch.chat-10589.test.js (7): main() with the real launchFor; own-bot folder ignored; seam control;
injected agentChat; chatFor arms; childEnv; launch(). Perturbing each of the three code points turns its tests red.
All 58 test files naming the touched code: 1847 tests, 0 failed. The PR's Windows shards run them on Windows.
