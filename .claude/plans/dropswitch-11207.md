# dropswitch-11207: take the marketplace switch out of Settings (kosmos#11207)

**Finished looks like:** Settings > Advanced shows no Marketplace row; New Agent opens the marketplace as 0.8.69 does
(on by default, #11117); `kosmos marketplace on|off` is unchanged; no test, check or shot still names the switch.

**Why (Splinter 2026-12-21 07:50, on Josh's question at 07:50 why there is a switch to turn the marketplace off):**
Josh's absolute-simplification rule. The switch (#11210, merged 12-21 00:37) has not shipped, so removing it before the
0.8.70 freeze means no person ever sees it. The terminal command stays. Josh can override.

**How:** revert the two code commits of #11210 (c8a14531a7, bce4a2b246). Their plan files stay as history.
