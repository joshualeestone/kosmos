package io.kosmos.app

import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatEmoji
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** kosmos#8046 audit item 8: the emoji picker's rules (the iPhone's ComposerExtras tests and the board's pjEmojiInsert). */
class ChatEmojiTest {

    /** web/index.html, found from wherever Gradle runs the tests (android/app or the repo). */
    private fun board(): String {
        var d: File? = File("").absoluteFile
        while (d != null) {
            val f = File(d, "web/index.html")
            if (f.isFile) return f.readText()
            d = d.parentFile
        }
        error("web/index.html not found above " + File("").absolutePath)
    }

    @Test fun theListIsTheBoardsEightyInItsOrder() {
        val html = board()
        val i = html.indexOf("const PJ_EMOJI = [")
        assertTrue("PJ_EMOJI is in web/index.html", i >= 0)
        val body = html.substring(i, html.indexOf("];", i))
        val board = Regex("'([^']+)'").findAll(body).map { it.groupValues[1] }.toList()
        assertEquals(80, board.size)
        assertEquals(board, ChatEmoji.all)
        assertEquals(80, ChatEmoji.all.toSet().size)
    }

    @Test fun aPickGoesInAtTheCursorAndTheCursorLandsAfterIt() {
        assertEquals(Pair("hi 👍 there", 5), ChatEmoji.insert("👍", "hi  there", 3, 3))
        assertEquals(Pair("👍", 2), ChatEmoji.insert("👍", "", 0, 0))
        assertEquals(Pair("hi👍", 4), ChatEmoji.insert("👍", "hi", 2, 2))
    }

    @Test fun aPickReplacesTheSelection() {
        assertEquals(Pair("a 🔥 c", 4), ChatEmoji.insert("🔥", "a bbb c", 2, 5))
        assertEquals("a reversed selection is the same selection", Pair("a 🔥 c", 4), ChatEmoji.insert("🔥", "a bbb c", 5, 2))
    }

    @Test fun anOutOfRangeCursorIsBroughtIntoTheText() {
        assertEquals(Pair("ab✅", 3), ChatEmoji.insert("✅", "ab", 9, 12))
        assertEquals(Pair("✅ab", 1), ChatEmoji.insert("✅", "ab", -4, -1))
    }

    @Test fun aCursorInsideAnEmojiNeverSplitsIt() {
        // "x👍y": 👍 is two UTF-16 units at 1 and 2; a cursor at 2 is between them.
        assertEquals(Pair("x🎉👍y", 3), ChatEmoji.insert("🎉", "x👍y", 2, 2))
        assertEquals("a selection ending inside one takes it whole", Pair("🎉y", 2), ChatEmoji.insert("🎉", "x👍y", 0, 2))
        assertEquals("a selection starting inside one takes it whole", Pair("x🎉", 3), ChatEmoji.insert("🎉", "x👍y", 2, 4))
    }

    @Test fun aPickGoesWhereTheBoxSaysWhileItHoldsTheSameWords() {
        assertEquals(Pair(2, 2), ChatEmoji.pickAt("abc", "abc", 2, 2, null))
        assertEquals(Pair(0, 3), ChatEmoji.pickAt("abc", "abc", 0, 3, null))
    }

    @Test fun theSelectionKeptWhenThePanelOpenedWinsOverTheCollapsedOne() {
        // The box losing focus collapsed "bc" (1..3) to a cursor at 3; the kept selection is what a pick replaces.
        assertEquals(Pair(1, 3), ChatEmoji.pickAt("abc", "abc", 3, 3, Pair(1, 3)))
    }

    @Test fun wordsChangedFromOutsideSendAPickToTheEnd() {
        // A send emptied the box while the panel was open, or a restore put words back: an old place means nothing.
        assertEquals(Pair(0, 0), ChatEmoji.pickAt("", "abc", 1, 3, Pair(1, 3)))
        assertEquals(Pair(5, 5), ChatEmoji.pickAt("hello", "abc", 1, 1, null))
    }

    @Test fun twoPicksInARowGoInOneAfterTheOther() {
        val (t1, c1) = ChatEmoji.insert("👍", "ok", 2, 2)
        val (t2, c2) = ChatEmoji.insert("👍", t1, c1, c1)
        assertEquals(Pair("ok👍👍", 6), Pair(t2, c2))
    }

    @Test fun everyQuickReactionIsInTheEighty() {
        // More's sheet marks the person's own among the 80, so each quick reaction has to be one of them.
        assertTrue(Chat.quickReactions.all { it in ChatEmoji.all })
    }

    @Test fun aReactionIsSpokenAsTheQuickRowSaysIt() {
        assertEquals("React with 🔥", ChatEmoji.reactSpoken("🔥", false))
        assertEquals("Remove your 🔥", ChatEmoji.reactSpoken("🔥", true))
    }
}
