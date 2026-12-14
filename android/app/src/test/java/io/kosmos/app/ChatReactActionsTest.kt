package io.kosmos.app

import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatMarkdown
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 (shell-to-main review, iteration 1): the TalkBack actions on one agent message never reach Compose's limit
 * of 32 (a crash whenever anything reads the screen). A message carries the reactions, More, Reply, Copy text and, on a
 * table, its links action, and the board keeps up to 20 reactions per message (engine/chat.js DM_REACTIONS_PER_MESSAGE).
 */
class ChatReactActionsTest {

    /** [n] of the person's reactions, none of them a quick one, so each is a "Remove your" and every quick one is offered. */
    private fun mine(n: Int) = (1..n).map { Chat.Reaction("x$it", 1, mine = true) }

    /** Every action ChatScreen gives one table message with all the items on (ChatScreen's actionsOf plus the links). */
    private fun allActions(pills: List<Chat.Reaction>) =
        Chat.reactActions(pills).size + 1 /* More */ + 1 /* Reply */ + 1 /* Copy text */ + 1 /* the table's links */

    @Test fun theBoardsWorstCaseKeepsEveryAction() {
        val pills = mine(20)
        assertEquals("seven to add and twenty to remove, none dropped", 27, Chat.reactActions(pills).size)
        assertTrue(allActions(pills) <= ChatMarkdown.maxCustomActions)
    }

    @Test fun moreThanTheBoardKeepsIsCappedUnderTheLimit() {
        for (n in 0..60) {
            val total = allActions(mine(n))
            assertTrue("$n of the person's reactions: $total actions", total <= ChatMarkdown.maxCustomActions)
        }
        assertEquals(Chat.maxReactActions, Chat.reactActions(mine(60)).size)
        assertTrue("the quick ones are still first", Chat.reactActions(mine(60)).first().first.startsWith("React with"))
    }
}
