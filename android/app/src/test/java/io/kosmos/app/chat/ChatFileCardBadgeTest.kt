package io.kosmos.app.chat

import io.kosmos.app.board.ChatFiles
import org.junit.Assert.assertEquals
import org.junit.Test

/** kosmos#8046 (shell-to-main review, iteration 6): the word on a file card's badge, every branch. */
class ChatFileCardBadgeTest {
    private fun a(name: String, kind: String) = ChatFiles.Attachment("0123456789abcdef01234567", name, "x/y", 1, kind,
        "/api/attachment/0123456789abcdef01234567")

    @Test fun theBadgeNamesTheFile() {
        assertEquals("a pdf says PDF whatever its name", "PDF", cardBadge(a("report", "pdf")))
        assertEquals("a short extension is shown", "DOCX", cardBadge(a("plan.docx", "other")))
        assertEquals("digits too", "MP3", cardBadge(a("song.mp3", "other")))
        assertEquals("a long extension falls back to the kind", "IMG", cardBadge(a("photo.heicsx", "image")))
        assertEquals("a name with no extension", "TXT", cardBadge(a("README", "text")))
        assertEquals("an extension that is not letters", "FILE", cardBadge(a("x.a-b", "other")))
        assertEquals("nothing known", "FILE", cardBadge(a("blob", "other")))
    }
}
