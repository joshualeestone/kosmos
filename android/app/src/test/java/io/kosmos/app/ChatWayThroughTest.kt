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

    @Test fun theSpokenWordsAreTheWordsShownWithoutTheArrow() {
        // Heard as seen: TalkBack's name is the line on screen, less the arrow drawn after it (as the iPhone's spoken
        // words leave out its board icon).
        for (way in listOf(Chat.WayThrough.ATTACHMENT, Chat.WayThrough.DRAFT)) {
            for (open in listOf(false, true)) {
                val spoken = Chat.wayThroughSpoken(way, "Dana")
                assertEquals(Chat.wayThroughLine(way, "Dana", open), spoken)
                assertFalse("the arrow is never spoken", spoken!!.contains(Chat.opensElsewhereMark))
            }
        }
        assertEquals("↗", Chat.opensElsewhereMark)
    }

    // MARK: the way a row is shown as (a question the agent waits on can be shown as a permission)

    @Test fun aRowNotAskedIsShownAsItCame() {
        for (way in Chat.WayThrough.values()) for (approval in listOf(false, true)) {
            assertEquals(way, Chat.wayShown(way, asking = false, approval = approval))
        }
    }

    @Test fun anAskedQuestionAwaitingApprovalIsAPermissionAndNeverAButton() {
        val shown = Chat.wayShown(Chat.WayThrough.QUESTION, asking = true, approval = true)
        assertEquals(Chat.WayThrough.PERMISSION, shown)
        assertFalse(Chat.wayThroughOpensBoard(shown))
        assertFalse(Chat.wayThroughOpensBoard(Chat.wayShown(Chat.WayThrough.QUESTION, asking = true, approval = false)))
    }

    @Test fun aFileOrUnsentWordsStayAButtonWhileTheAgentWaits() {
        for (way in listOf(Chat.WayThrough.ATTACHMENT, Chat.WayThrough.DRAFT)) for (approval in listOf(false, true)) {
            assertTrue(Chat.wayThroughOpensBoard(Chat.wayShown(way, asking = true, approval = approval)))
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
        assertTrue("shown as Chat.wayShown says", b.contains("val way = Chat.wayShown(r.wayThrough, asking, approval)"))
        assertTrue("decides by Chat.wayThroughSpoken", b.contains("val spoken = Chat.wayThroughSpoken(way, name)"))
        assertTrue("a button only where there are spoken words", b.contains("if (spoken != null) {"))
        val click = b.indexOf(".clickable(role = Role.Button, onClick = onOpenBoard)")
        val name = b.indexOf(".clearAndSetSemantics { contentDescription = spoken; role = Role.Button }")
        assertTrue("a click with the Button role that calls onOpenBoard", click >= 0)
        assertTrue("TalkBack hears the spoken words once, the arrow and the shown text cleared", name >= 0)
        // On one element: the semantics after the click, so the click's own action stays and only what is under it is
        // cleared (before it, the click's role and action would be cleared too).
        assertTrue("the name is set after the click, on the same element", name > click &&
            !b.substring(click, name).contains("Box(") && !b.substring(click, name).contains("Text("))
        assertTrue("the arrow is drawn after the words", b.contains("Text(line + \" \" + Chat.opensElsewhereMark"))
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
