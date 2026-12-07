package io.kosmos.app

import io.kosmos.app.board.Chat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** kosmos#8046 slice C: which kept rows offer Copy text, and what it copies. */
class ChatCopyTest {
    private fun row(m: Map<String, Any>) = Chat.parseRows(listOf(m)).single()

    @Test fun theAgentsAndThePersonsMessagesCopyTheirTextAsTheMacHoldsIt() {
        assertEquals("**Draft ready.** It is in Files.", Chat.copyText(row(mapOf("at" to "2026-12-05T09:14:00Z", "from" to "dana", "text" to "**Draft ready.** It is in Files."))))
        assertEquals("Cut the intro.", Chat.copyText(row(mapOf("at" to "2026-12-05T10:02:00Z", "text" to "Cut the intro."))))
    }

    @Test fun aKosmosLineAWayThroughLineAndBlankWordsHaveNoMenu() {
        assertNull(Chat.copyText(row(mapOf("at" to "2026-12-05T09:10:00Z", "text" to "Dana started", "kind" to "kosmos"))))
        val said = row(mapOf("at" to "2026-12-05T09:10:00Z", "from" to "dana", "text" to "Which one?"))
        assertNull(Chat.copyText(said.copy(text = " \n ")))
        assertEquals("Which one?", Chat.copyText(said))
        Chat.WayThrough.values().forEach { assertNull(it.name, Chat.copyText(said.copy(wayThrough = it))) }
    }
}
