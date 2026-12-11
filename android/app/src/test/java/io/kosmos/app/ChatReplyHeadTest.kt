package io.kosmos.app

import io.kosmos.app.board.Chat
import io.kosmos.app.board.Chat.ReplyHead
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** kosmos#8046 slice C2 part 1: the line over a reply, ported from the iPhone's checks (ios/LogicTests "replying and reacting"). */
class ChatReplyHeadTest {
    private fun row(id: String, at: String?, text: String, who: Chat.Who, replyTo: String? = null, files: Boolean = false) =
        Chat.Row(id = id, atRaw = at, at = null, text = text, who = who, replyTo = replyTo, hasFiles = files)

    private val rows = listOf(
        row("a", "2026-10-24T10:00:00.000Z", "Here are pages 1 to 8.", Chat.Who.AGENT),
        row("b", "2026-10-24T10:01:00.000Z", "Thanks, the captions next?", Chat.Who.PERSON, replyTo = "2026-10-24T10:00:00.000Z"),
        row("c", "2026-10-24T10:02:00.000Z", "On it", Chat.Who.AGENT, replyTo = "2026-10-20T09:00:00.000Z"),
        row("d", "2026-10-24T10:03:00.000Z", "ok", Chat.Who.PERSON, replyTo = "2026-10-24T10:00:30.000Z"),
    )

    /** The wire's replyTo reaches the row (the iPhone's premise check), from the same JSON shape. */
    @Test fun aRowCarriesWhatItAnswers() {
        val parsed = Chat.parseRows(listOf(
            mapOf("at" to "2026-10-24T10:00:00.000Z", "text" to "Here are pages 1 to 8.", "from" to "dana"),
            mapOf("at" to "2026-10-24T10:01:00.000Z", "text" to "Thanks, the captions next?", "from" to null,
                "replyTo" to "2026-10-24T10:00:00.000Z", "delivery" to mapOf("state" to "placed")),
        ))
        assertEquals(2, parsed.size)
        assertNull(parsed[0].replyTo)
        assertEquals("2026-10-24T10:00:00.000Z", parsed[1].replyTo)
        assertEquals(ReplyHead.Answers("Dana", "Here are pages 1 to 8."), Chat.replyHead(parsed[1].replyTo, parsed, "Dana", olderLeft = 0))
        assertEquals(setOf(parsed[1].id), Chat.repliesUnderOriginal(parsed))
    }

    @Test fun aReplyNamesWhoAndWhatItAnswers() {
        assertEquals(ReplyHead.Answers("Dana", "Here are pages 1 to 8."), Chat.replyHead(rows[1].replyTo, rows, "Dana", olderLeft = 4))
        val toMine = Chat.replyHead("2026-10-24T10:01:00.000Z", rows, "Dana", olderLeft = 0)
        assertEquals("the person's own message is You", ReplyHead.Answers("You", "Thanks, the captions next?"), toMine)
    }

    @Test fun furtherBackOnlyWhenOlderMessagesAreLeftOut() {
        assertEquals(ReplyHead.FurtherBack, Chat.replyHead(rows[2].replyTo, rows, "Dana", olderLeft = 4))
        assertEquals("nothing older left out", ReplyHead.Unavailable, Chat.replyHead(rows[2].replyTo, rows, "Dana", olderLeft = 0))
        assertEquals("should be here but is not", ReplyHead.Unavailable, Chat.replyHead(rows[3].replyTo, rows, "Dana", olderLeft = 4))
        assertNull("answers nothing", Chat.replyHead(rows[0].replyTo, rows, "Dana", olderLeft = 4))
    }

    @Test fun theLineAndItsSpokenWords() {
        val h = ReplyHead.Answers("Dana", "Here are pages 1 to 8.")
        assertEquals("Dana: Here are pages 1 to 8.", Chat.replyHeadShown(h))
        assertEquals("no second stop", "Answers Dana: Here are pages 1 to 8.", Chat.replyHeadWords(h))
        assertEquals("Answers You: ok.", Chat.replyHeadWords(ReplyHead.Answers("You", "ok")))
        assertEquals("Answers You: wait…", Chat.replyHeadWords(ReplyHead.Answers("You", "wait…")))
        assertEquals("Original message is further back", Chat.replyHeadShown(ReplyHead.FurtherBack))
        assertEquals("Original message unavailable.", Chat.replyHeadWords(ReplyHead.Unavailable))
    }

    @Test fun aReplyRightUnderItsOriginalHasNoLineOnScreen() {
        assertEquals(setOf("b"), Chat.repliesUnderOriginal(rows))
        val chained = rows.toMutableList().apply {
            add(2, row("second", "2026-10-24T10:01:30.000Z", "and the cover", Chat.Who.PERSON, replyTo = "2026-10-24T10:00:00.000Z"))
        }
        assertEquals("the chain", setOf("b", "second"), Chat.repliesUnderOriginal(chained))
        val broken = rows.toMutableList().apply {
            add(2, row("other", "2026-10-24T10:01:20.000Z", "unrelated", Chat.Who.AGENT))
            add(3, row("second", "2026-10-24T10:01:30.000Z", "and the cover", Chat.Who.PERSON, replyTo = "2026-10-24T10:00:00.000Z"))
        }
        assertEquals("a message between breaks the chain", setOf("b"), Chat.repliesUnderOriginal(broken))
    }

    @Test fun theGist() {
        assertEquals("a message", Chat.replyGist(row("e", "T", "  ", Chat.Who.AGENT)))
        assertEquals("two", Chat.replyGist(row("w", "T", "\n  two\nlines", Chat.Who.AGENT)))
        // The first file's name, as the iPhone; "a file" only when none of the files could be read.
        val pdf = io.kosmos.app.board.ChatFiles.Attachment(id = "0123456789abcdef01234567", name = "Q3 report.pdf",
            type = "application/pdf", size = 10, kind = "pdf", url = "/api/attachment/0123456789abcdef01234567")
        assertEquals("Q3 report.pdf", Chat.replyGist(row("f", "T", " ", Chat.Who.AGENT, files = true).copy(files = listOf(pdf, pdf.copy(name = "b.png")))))
        assertEquals("a file", Chat.replyGist(row("g", "T", " ", Chat.Who.AGENT, files = true)))
        assertEquals("pages are in", Chat.replyGist(row("n", "T", "Dana: pages are in", Chat.Who.AGENT), "Dana", "dana"))
        assertEquals("the person's own words keep a leading name", "Dana: pages are in",
            Chat.replyGist(row("p", "T", "Dana: pages are in", Chat.Who.PERSON), "Dana", "dana"))
    }

    @Test fun replyWords() {
        assertEquals("a".repeat(80) + "…", Chat.replyWords("a".repeat(90)))
        assertEquals("ok", Chat.replyWords("ok"))
        assertEquals("at most two marks", "é́x", Chat.replyWords("é́́́x"))
        val flags = "a".repeat(79) + "🇺🇸" + "bbb"
        assertEquals("cut by code point", "a".repeat(79) + "🇺" + "…", Chat.replyWords(flags))
        assertEquals("CRLF and BOM lines are blank", "hello", Chat.replyWords("\r\n﻿  \r\nhello\r\nworld"))
        assertEquals("trailing space before the cut goes", "a".repeat(79) + "…", Chat.replyWords("a".repeat(79) + " " + "b".repeat(10)))
        assertEquals("a no-break space too, as JavaScript's \\s", "a".repeat(78) + "\u2026", Chat.replyWords("a".repeat(78) + "\u00A0\u3000" + "b".repeat(10)))
    }

    @Test fun dropSelfName() {
        assertEquals("here it is", Chat.dropSelfName("Dana: here it is", listOf("Dana", "dana")))
        assertEquals("hi", Chat.dropSelfName("**Dana**: hi", listOf("Dana")))
        assertEquals("hi", Chat.dropSelfName("Dana - hi", listOf("Dana")))
        assertEquals("Dana-style copy", Chat.dropSelfName("Dana-style copy", listOf("Dana")))
        assertEquals("dana: x", Chat.dropSelfName("dana: x", listOf("Dana")))
        assertEquals("Dana:", Chat.dropSelfName("Dana:", listOf("Dana")))
        assertEquals("Dana:/x", Chat.dropSelfName("Dana:/x", listOf("Dana")))
        assertEquals("hi", Chat.dropSelfName("**Dana:** hi", listOf("Dana")))
        assertEquals("hi", Chat.dropSelfName("__Dana__: hi", listOf("Dana")))
        assertEquals("longest first", "hi", Chat.dropSelfName("Dana Claude: hi", listOf("Dana", "Dana Claude")))
        assertEquals("non-ASCII digit after the colon", "٣", Chat.dropSelfName("Dana:٣", listOf("Dana")))
        assertEquals("Dana:3 pages", Chat.dropSelfName("Dana:3 pages", listOf("Dana")))
        assertEquals("a name with regex marks", "ok", Chat.dropSelfName("A.I. (bot): ok", listOf("A.I. (bot)")))
        assertEquals("blank lines after the name go", "next", Chat.dropSelfName("Dana:\n\nnext", listOf("Dana")))
        assertEquals("a name given with a no-break space around it", "hi", Chat.dropSelfName("Dana: hi", listOf("\u00A0Dana\u00A0")))
    }
}
