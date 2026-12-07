'use strict';

/**
 * What a Grok agent's launch sets ON TOP OF the ten compatibility cells in win32keyed.js GROK_COMPAT_OFF
 * (kosmos#9897, 2026-12-06), on the Mac (bin/agent-supervisor.sh) and on Windows (win32keyed.js turnEnv, kosmos#10222),
 * both from these objects. create.test.js pins the Mac launcher to the ten plus everything here, and
 * win32keyed.grokrest-10222.test.js pins the Windows turn env to the same.
 *
 * GROK_COMPAT_OFF_REST: grok's binary names EIGHTEEN cells, three families (CLAUDE, CURSOR, CODEX) times six (SKILLS,
 * RULES, AGENTS, MCPS, HOOKS, SESSIONS). These are the eight the ten leave out: the two SESSIONS cells and the Codex
 * family. Measured closed on grok 1.0.100 (a fake home of marker files, a fake model on 127.0.0.1): they do nothing
 * yet (grok's guide: sessions cells "staged; no scanner consumer yet", Codex cells "reserved and currently inert"),
 * and with every cell at its default nothing from a ~/.codex or from Claude's transcripts reached a request. They
 * are set off anyway, so they are already off on the day a grok update gives them something to read. (grok 1.0.41's
 * documents gave the Codex cells no environment name; the 1.0.100 binary names them.) Not measured: whether grok
 * opens those files without sending them.
 *
 * GROK_AGENT_OFF: from grok 1.0.77 a subagent file in the person's ~/.claude/agents has its name and description
 * sent with EVERY request, and no compatibility cell gates it (measured closed on 1.0.77 and 1.0.100; 1.0.41 does
 * not do it). GROK_SUBAGENTS=0 stops it on all three. It is set for every Grok agent and not only for a newer grok,
 * because the version is not ours to rely on: grok updates itself by default, and where Kosmos has installed no
 * copy the launcher runs the person's own. THE COST: a Kosmos Grok agent cannot spawn Grok subagents. REOPEN when
 * grok has a control that leaves ~/.claude/agents out (a per-name [subagents.toggle] works only in the grok home,
 * which for a default-account agent is the person's own, so it is not that control).
 *
 * WHAT NOTHING HERE STOPS: a plugin enabled for Claude. No environment variable does; engine/grokplugins.js names
 * them in the agent's work folder before every launch (measured the same day on 1.0.41, 1.0.77 and 1.0.100: with a
 * plugin named there its server does not start and its text is not sent). That step runs on the Mac
 * (bin/agent-supervisor.sh). On Windows it is kosmos#9933's own change (pull request #10359; that card says whether it
 * is on main): until it is, a Windows Grok agent still gets the person's Claude plugins. The parity here is the settings.
 */
const GROK_COMPAT_OFF_REST = Object.freeze({
  GROK_CLAUDE_SESSIONS_ENABLED: 'false',
  GROK_CURSOR_SESSIONS_ENABLED: 'false',
  GROK_CODEX_HOOKS_ENABLED: 'false',
  GROK_CODEX_AGENTS_ENABLED: 'false',
  GROK_CODEX_RULES_ENABLED: 'false',
  GROK_CODEX_SKILLS_ENABLED: 'false',
  GROK_CODEX_MCPS_ENABLED: 'false',
  GROK_CODEX_SESSIONS_ENABLED: 'false',
});
const GROK_AGENT_OFF = Object.freeze({ GROK_SUBAGENTS: '0' });

module.exports = { GROK_COMPAT_OFF_REST, GROK_AGENT_OFF };
