package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.push.PushLogic
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The agent-name rule is written in web/sw.js (TAP_SESSION) and twice here: all three must say the same. */
class AgentSessionRuleTest {
    @Test fun bothRulesAgreeWithTheServiceWorkers() {
        val m = Regex("const TAP_SESSION = /\\^(.+)\\$/;").find(File("../../web/sw.js").readText())
        assertNotNull("web/sw.js declares TAP_SESSION as an anchored regex", m)
        val rule = Regex(m!!.groupValues[1])
        val names = (0..0x17f).map { it.toChar().toString() }.flatMap { listOf(it, "a$it", "${it}a") } +
            listOf("", "leo", "release-notes_2", "a".repeat(64), "a".repeat(65), "leo.x", "../x", "leo?tab=settings",
                "leo&agent=x", "leo%2Fx", "l\u0435o", "\u212Aosmos", "leo\n")
        assertTrue("both answers are covered", names.any { rule.matches(it) } && names.any { !rule.matches(it) })
        for (s in names) {
            assertEquals("Agents: $s", rule.matches(s), Agents.isAgentSession(s))
            assertEquals("PushLogic: $s", rule.matches(s), PushLogic.isAgentSession(s))
        }
    }
}
