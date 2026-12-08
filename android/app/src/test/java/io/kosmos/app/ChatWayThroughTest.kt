package io.kosmos.app

import io.kosmos.app.board.Chat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#8046: the way-through pill. A file or unsent words is a button that opens this agent's chat on the computer's
 * board, named for TalkBack in the iPhone's words (ChatView.swift WayThroughRow and wayWords); a question or a
 * permission opens nothing (kosmos#8952).
 */
class ChatWayThroughTest {

    // MARK: which rows are buttons (the iPhone's `action: asked == nil ? openOnBoard : nil`)

    @Test fun aFileAndUnsentWordsOpenTheBoard() {
        assertTrue(Chat.wayThroughOpensBoard(Chat.WayThrough.ATTACHMENT))
        assertTrue(Chat.wayThroughOpensBoard(Chat.WayThrough.DRAFT))
    }

    @Test fun aQuestionAndAPermissionOpenNothing() {
        assertFalse(Chat.wayThroughOpensBoard(Chat.WayThrough.QUESTION))
        assertFalse(Chat.wayThroughOpensBoard(Chat.WayThrough.PERMISSION))
    }

    @Test fun everyKindIsDecided() {
        // A new kind added later must be decided here too, not fall through as a button or as plain text unnoticed.
        assertEquals(setOf(Chat.WayThrough.ATTACHMENT, Chat.WayThrough.DRAFT),
            Chat.WayThrough.values().filter(Chat::wayThroughOpensBoard).toSet())
        assertEquals(4, Chat.WayThrough.values().size)
    }

    // MARK: what TalkBack says (the iPhone's wayWords, verbatim)

    @Test fun aFileIsSpokenInTheIphonesWords() {
        assertEquals("A file. Open it on your computer's board", Chat.wayThroughSpoken(Chat.WayThrough.ATTACHMENT, "Dana"))
    }

    @Test fun unsentWordsAreSpokenWithTheAgentsName() {
        assertEquals("Words sat unsent in Dana's input box. See them on your computer's board",
            Chat.wayThroughSpoken(Chat.WayThrough.DRAFT, "Dana"))
    }

    @Test fun aQuestionOrPermissionHasNoButtonName() {
        assertNull(Chat.wayThroughSpoken(Chat.WayThrough.QUESTION, "Dana"))
        assertNull(Chat.wayThroughSpoken(Chat.WayThrough.PERMISSION, "Dana"))
    }

    @Test fun theSpokenWordsAreTheWordsShown() {
        // Heard as seen: the line on screen and TalkBack's name are one sentence (the iPhone's pill carries an icon its
        // spoken words leave out; this pill has none).
        for (way in listOf(Chat.WayThrough.ATTACHMENT, Chat.WayThrough.DRAFT)) {
            for (open in listOf(false, true)) {
                assertEquals(Chat.wayThroughLine(way, "Dana", open), Chat.wayThroughSpoken(way, "Dana"))
            }
        }
    }

    // MARK: the tap reaches the board (wiring in ChatScreen.kt; this suite has no Compose test rule)

    private fun chatScreen(): String {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            for (f in listOf(File(dir, SCREEN), File(dir, "android/app/$SCREEN"), File(dir, "app/$SCREEN"))) if (f.isFile) return f.readText()
            dir = dir.parentFile
        }
        error("no $SCREEN above ${System.getProperty("user.dir")}")
    }

    /** The way-through branch of MessageRow, from its `r.wayThrough != null ->` to the next branch (`else ->` at the
     *  same depth is the bubble). */
    private fun wayBranch(src: String): String {
        val start = src.indexOf("r.wayThrough != null -> {")
        assertTrue("MessageRow has a way-through branch", start >= 0)
        val end = src.indexOf("\n        else -> {", start)
        assertTrue("the way-through branch ends before the bubble", end > start)
        return src.substring(start, end)
    }

    @Test fun theButtonCallsOnOpenBoardWithAButtonRole() {
        val b = wayBranch(chatScreen())
        assertTrue("decides by Chat.wayThroughSpoken", b.contains("Chat.wayThroughSpoken(way, name)"))
        assertTrue("a click with the Button role that calls onOpenBoard",
            Regex("""\.clickable\(role = Role\.Button, onClick = onOpenBoard\)""").containsMatchIn(b))
        assertTrue("TalkBack's name is the spoken words", b.contains("contentDescription = spoken"))
        assertTrue("only when there are spoken words and an action", b.contains("if (spoken != null && onOpenBoard != null)"))
    }

    @Test fun onOpenBoardReachesTheRow() {
        val src = chatScreen()
        // ChatScreen -> Conversation -> MessageRow: both calls pass it on, so the row is never left with the null default.
        val call = Regex("""Conversation\(name, thread,[\s\S]*?onOpenBoard = onOpenBoard\) \}""")
        assertTrue("ChatScreen passes onOpenBoard to Conversation", call.containsMatchIn(src))
        val row = Regex("""else MessageRow\(it, name,[\s\S]*?files = files, onOpenBoard = onOpenBoard\)""")
        assertTrue("Conversation passes onOpenBoard to MessageRow", row.containsMatchIn(src))
    }

    private companion object {
        const val SCREEN = "src/main/java/io/kosmos/app/chat/ChatScreen.kt"
    }
}
