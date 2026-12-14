package io.kosmos.app

import io.kosmos.app.board.Chat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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

    // kosmos#8046, E1's follow-up: a message drawn as file cards (the iPhone's FilesBubble sheet).
    private val pdf = mapOf("name" to "Q3.pdf", "type" to "application/pdf", "size" to 2_516_582, "kind" to "pdf",
        "url" to "/api/attachment/0123456789abcdef01234567")
    private val png = pdf + mapOf("name" to "chart.png", "type" to "image/png", "kind" to "image",
        "url" to "/api/attachment/0123456789abcdef01234568")

    @Test fun aFileMessageCopiesTheWordsShownAboveItsCards() {
        val r = row(mapOf("at" to "2026-12-08T09:00:00Z", "from" to "dana", "text" to "Here is the **Q3** report.", "attachment" to pdf))
        assertEquals(Chat.WayThrough.ATTACHMENT, r.wayThrough)
        assertNull(Chat.copyText(r))   // the ordinary rule offers none: a file row is a way-through row
        assertEquals("Here is the **Q3** report.", Chat.copyTextOfFiles(r))
    }

    @Test fun aMessageOfOnlyFilesCopiesNothingNotItsFileNames() {
        // The Mac writes the file names as the text of a message with only files; the cards already show them.
        assertNull(Chat.copyTextOfFiles(row(mapOf("at" to "2026-12-08T09:00:00Z", "from" to "dana", "text" to "Q3.pdf", "attachment" to pdf))))
        assertNull(Chat.copyTextOfFiles(row(mapOf("at" to "2026-12-08T09:00:00Z", "from" to "dana", "text" to "Q3.pdf, chart.png",
            "attachments" to listOf(pdf, png)))))
        assertNull(Chat.copyTextOfFiles(row(mapOf("at" to "2026-12-08T09:00:00Z", "from" to "dana", "text" to " \n ", "attachment" to pdf))))
        // The file name padded, as the Mac may write it, is still only the file name.
        assertNull(Chat.copyTextOfFiles(row(mapOf("at" to "2026-12-08T09:00:00Z", "from" to "dana", "text" to " Q3.pdf\n", "attachment" to pdf))))
        assertNull(Chat.copyTextOfFiles(row(mapOf("at" to "2026-12-08T09:00:00Z", "text" to "Look", "kind" to "kosmos", "attachment" to pdf))))
        // Words that only begin with the names are words: they are copied whole.
        assertEquals("Q3.pdf, chart.png and the notes", Chat.copyTextOfFiles(row(mapOf("at" to "2026-12-08T09:00:00Z", "from" to "dana",
            "text" to "Q3.pdf, chart.png and the notes", "attachments" to listOf(pdf, png)))))
    }

    @Test fun theMenuOffersOnlyWhatAppliesInTheSheetsOrder() {
        val (react, reply, copy) = Triple(Chat.MenuItem.REACT, Chat.MenuItem.REPLY, Chat.MenuItem.COPY)
        // Files alone on the agent's own message: the reactions and Reply, and no Copy text of nothing.
        assertEquals(listOf(react, reply), Chat.menuItems(copy = null, reply = true, react = true))
        // Words on the person's own message: Copy text only.
        assertEquals(listOf(copy), Chat.menuItems(copy = "Cut the intro.", reply = false, react = false))
        // Everything: the sheet's order.
        assertEquals(listOf(react, reply, copy), Chat.menuItems(copy = "words", reply = true, react = true))
        // Nothing offered: no menu, so no long press either.
        assertTrue(Chat.menuItems(copy = null, reply = false, react = false).isEmpty())
        assertEquals(listOf(reply), Chat.menuItems(copy = null, reply = true, react = false))
    }

    @Test fun talkBackHearsReplyThenTheReactionsThenCopy() {
        val (react, reply, copy) = Triple(Chat.MenuItem.REACT, Chat.MenuItem.REPLY, Chat.MenuItem.COPY)
        assertEquals(listOf(reply, react, copy), Chat.actionOrder(Chat.menuItems(copy = "words", reply = true, react = true)))
        assertEquals(listOf(reply, react), Chat.actionOrder(Chat.menuItems(copy = null, reply = true, react = true)))
    }

    @Test fun aFileCardOffersTheReactionsThenReplyAndNeverCopy() {
        val (react, reply) = Chat.MenuItem.REACT to Chat.MenuItem.REPLY
        // The iPhone's replyActionList on a FilesBubble row: the reactions, then Reply; Copy text stays on the words.
        assertEquals(listOf(react, reply), Chat.cardItems(Chat.menuItems(copy = "words", reply = true, react = true)))
        assertEquals(listOf(reply), Chat.cardItems(Chat.menuItems(copy = "words", reply = true, react = false)))
        // The person's own message with words: nothing on the cards (Copy text is on the words).
        assertEquals(emptyList<Chat.MenuItem>(), Chat.cardItems(Chat.menuItems(copy = "words", reply = false, react = false)))
    }

    @Test fun theWordsAboveFileCardsReadTheCardsOrderThenCopy() {
        val (react, reply, copy) = Triple(Chat.MenuItem.REACT, Chat.MenuItem.REPLY, Chat.MenuItem.COPY)
        // One order from the words to each card: the reactions, Reply, then Copy text where there are words.
        assertEquals(listOf(react, reply, copy), Chat.filesWordsOrder(Chat.menuItems(copy = "words", reply = true, react = true)))
        assertEquals(listOf(react, reply), Chat.filesWordsOrder(Chat.menuItems(copy = null, reply = true, react = true)))
        assertEquals(listOf(copy), Chat.filesWordsOrder(Chat.menuItems(copy = "words", reply = false, react = false)))
    }
}
