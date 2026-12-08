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

    @Test fun theArrowIsDrawnButNeverSpoken() {
        // As the iPhone's spoken words leave out its board icon. (That the spoken words are the iPhone's own is pinned
        // above, word for word.)
        assertEquals("\u2197\uFE0E", Chat.opensElsewhereMark)
        for (way in listOf(Chat.WayThrough.ATTACHMENT, Chat.WayThrough.DRAFT)) {
            assertFalse(Chat.wayThroughSpoken(way, "Dana")!!.contains(Chat.opensElsewhereMark))
        }
    }

    // MARK: the agent's name in the line (the iPhone's wayText: semibold, the asked colour)

    @Test fun unsentWordsMarkTheAgentsName() {
        val line = Chat.wayThroughLine(Chat.WayThrough.DRAFT, "Dana Ruiz", open = false)
        val at = Chat.wayThroughNameAt(Chat.WayThrough.DRAFT, line, "Dana Ruiz")!!
        assertEquals("Dana Ruiz", line.substring(at))
        assertEquals("Words sat unsent in ", line.substring(0, at.first))
    }

    @Test fun aFileLineHasNoNameToMark() {
        val line = Chat.wayThroughLine(Chat.WayThrough.ATTACHMENT, "Dana", open = false)
        assertNull(Chat.wayThroughNameAt(Chat.WayThrough.ATTACHMENT, line, "Dana"))
    }

    @Test fun aNameThatIsNotWhereExpectedIsNotMarked() {
        // An empty name, or a line that does not start as the draft line does: nothing marked, never a wrong range.
        assertNull(Chat.wayThroughNameAt(Chat.WayThrough.DRAFT, "Words sat unsent in 's input box.", ""))
        assertNull(Chat.wayThroughNameAt(Chat.WayThrough.DRAFT, "Something else entirely", "Dana"))
    }

    @Test fun theDrawnLineMarksExactlyTheName() {
        val style = androidx.compose.ui.text.SpanStyle(fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold)
        val line = Chat.wayThroughLine(Chat.WayThrough.DRAFT, "Dana Ruiz", open = false)
        val drawn = io.kosmos.app.chat.WayThroughText.drawn(Chat.WayThrough.DRAFT, line, "Dana Ruiz", style)
        assertEquals(line + " " + Chat.opensElsewhereMark, drawn.text)   // the words unchanged, then the arrow
        val span = drawn.spanStyles.single()
        assertEquals(style, span.item)
        assertEquals("Dana Ruiz", drawn.text.substring(span.start, span.end))
        // A file's line names nobody: no span, the words and the arrow.
        val file = Chat.wayThroughLine(Chat.WayThrough.ATTACHMENT, "Dana", open = false)
        val plain = io.kosmos.app.chat.WayThroughText.drawn(Chat.WayThrough.ATTACHMENT, file, "Dana", style)
        assertEquals(file + " " + Chat.opensElsewhereMark, plain.text)
        assertTrue(plain.spanStyles.isEmpty())
    }

    @Test fun theRowDrawsTheTestedLine() {
        val b = wayBranch(chatScreen())
        assertTrue(b.contains("Text(WayThroughText.drawn(way, line, name, SpanStyle(fontWeight = FontWeight.SemiBold, color = p.askedWord))"))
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
        val end = src.indexOf("\n        else ->", start)
        assertTrue("the way-through branch ends before the bubble", end > start)
        return src.substring(start, end)
    }

    @Test fun theButtonCallsOnOpenBoardWithAButtonRole() {
        val b = wayBranch(chatScreen())
        assertTrue("shown as Chat.wayShown says", b.contains("val way = Chat.wayShown(r.wayThrough, asking, approval)"))
        assertTrue("decides by Chat.wayThroughSpoken", b.contains("val spoken = Chat.wayThroughSpoken(way, name)"))
        assertTrue("a button only where there are spoken words", b.contains("if (spoken != null) {"))
        val click = b.indexOf(".clickable(role = Role.Button, onClickLabel = \"Open\", onClick = onOpenBoard)")
        val name = b.indexOf(".clearAndSetSemantics { contentDescription = spoken; role = Role.Button; onClick(label = \"Open\") { onOpenBoard(); true } }")
        assertTrue("a click with the Button role that calls onOpenBoard", click >= 0)
        assertTrue("TalkBack hears the spoken words once, the arrow and the shown text cleared, and can still activate it", name >= 0)
        // On one element: the semantics after the click, so the click's own action stays and only what is under it is
        // cleared (before it, the click's role and action would be cleared too).
        assertTrue("the name is set after the click, on the same element", name > click &&
            !b.substring(click, name).contains("Box(") && !b.substring(click, name).contains("Text("))
        // IconButton order on that same element: the minimum size first (a 48dp tap area, the pill centred in it), then
        // the pill's own fill, edge and click, so the press highlight and focus box are the pill's size.
        val size = b.indexOf(".minimumInteractiveComponentSize()")
        val fill = b.indexOf(".clip(shape).background(p.card)")
        val edge = b.indexOf("Modifier.border(0.5.dp, edge, shape)")
        val pad = b.indexOf(".padding(horizontal = 12.dp, vertical = 9.dp)")
        assertTrue("the minimum size comes first, then the pill's fill and edge, then the click, on one element",
            size in 0 until fill && fill < edge && edge < click && !b.substring(size, name).contains("Box("))
        // The pill's padding inside the click and semantics, so the highlight covers the whole pill, not only its words.
        assertTrue("the padding comes last on that element", pad > name && !b.substring(name, pad).contains("Box("))
        // And the rows that are not buttons (a question, a permission) take no tap at all.
        val plain = b.indexOf("} else {", pad)
        assertTrue("the plain-text branch is found", plain > pad)
        assertFalse("a question or permission line is never clickable", b.substring(plain).contains("clickable"))
        assertTrue("the arrow is drawn after the words (WayThroughText.drawn, tested)", b.contains("Text(WayThroughText.drawn("))
    }

    @Test fun theEdgeIsTheIphonesLightOnlyHairline() {
        assertTrue("drawn 0.5dp, as the iPhone's 0.5pt and the file cards", wayBranch(chatScreen()).contains("Modifier.border(0.5.dp, edge, shape)"))
        // ChatView.swift's Palette.pillStroke: 0xe3e1dc in light, none in dark.
        assertEquals(androidx.compose.ui.graphics.Color(0xFFE3E1DC), io.kosmos.app.chat.ChatPalette(dark = false).pillStroke)
        assertNull(io.kosmos.app.chat.ChatPalette(dark = true).pillStroke)
    }

    @Test fun onOpenBoardReachesTheRow() {
        val src = chatScreen()
        // ChatScreen -> Conversation -> MessageRow: both calls pass it on (the compiler requires it; this pins that it is
        // the screen's own onOpenBoard that is passed, not a stand-in such as {}).
        val call = Regex("""Conversation\(name, thread,[\s\S]*?onOpenBoard = onOpenBoard\) \}""")
        assertTrue("ChatScreen passes onOpenBoard to Conversation", call.containsMatchIn(src))
        val row = Regex("""else MessageRow\(it, name,[\s\S]*?files = files, onOpenBoard = onOpenBoard\)""")
        assertTrue("Conversation passes onOpenBoard to MessageRow", row.containsMatchIn(src))
    }

    private companion object {
        const val SCREEN = "src/main/java/io/kosmos/app/chat/ChatScreen.kt"
    }
}
