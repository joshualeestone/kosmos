package io.kosmos.app

import io.kosmos.app.board.ChatFiles
import io.kosmos.app.board.ChatFiles.CardState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 slice E1: files in the native chat, pinned to the iPhone's Board files logic (BoardLogic.swift). */
class ChatFilesTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val cookie = "abc.DEF-123_x"
    private val id = "0123456789abcdef01234567"
    private val route = "/api/attachment/$id"

    /** A small fixed stand-in for MimeTypeMap. */
    private val lookup = object : ChatFiles.MimeLookup {
        val types = mapOf(
            "pdf" to "application/pdf", "png" to "image/png", "jpg" to "image/jpeg", "txt" to "text/plain",
            "html" to "text/html", "svg" to "image/svg+xml", "xml" to "text/xml",
            "bin" to "application/octet-stream", "crtx" to "application/x-x509-ca-cert",
            "docx" to "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        override fun typeFor(ext: String) = types[ext]
        override fun extFor(type: String) = types.entries.firstOrNull { it.value == type }?.key
    }

    private fun file(name: String = "Q3.pdf", type: String = "application/pdf", size: Any? = 2_516_582, kind: String = "pdf",
                     url: String = route, incomplete: Any? = null): Map<String, Any?> =
        mapOf("name" to name, "type" to type, "size" to size, "kind" to kind, "url" to url, "incomplete" to incomplete)

    // MARK: parse (Board.parseAttachments)

    @Test fun manyFilesWinOverTheSingleOne() {
        val other = "/api/attachment/ffffffffffffffffffffffff"
        val got = ChatFiles.parse(mapOf("attachments" to listOf(file(), file(name = "b.png", url = other)), "attachment" to file(name = "single")))
        assertEquals(listOf("Q3.pdf", "b.png"), got.map { it.name })
        assertEquals(listOf(id, "ffffffffffffffffffffffff"), got.map { it.id })
    }

    @Test fun theSingleFileIsReadWhenThereIsNoList() {
        assertEquals(listOf("single"), ChatFiles.parse(mapOf("attachments" to emptyList<Any>(), "attachment" to file(name = "single"))).map { it.name })
        assertEquals(emptyList<ChatFiles.Attachment>(), ChatFiles.parse(mapOf("text" to "hi")))
    }

    @Test fun aFileThatIsNotTheBoardsOwnRouteIsDropped() {
        val bad = listOf(
            "https://elsewhere.example/api/attachment/$id", "/api/attachment/$id/../x", "/api/attachment/${id.uppercase()}",
            "/api/attachment/${id}0", "/api/attachment/abc", "/api/agents", "//elsewhere/api/attachment/$id", "",
        )
        for (u in bad) assertEquals(u, emptyList<ChatFiles.Attachment>(), ChatFiles.parse(mapOf("attachment" to file(url = u))))
        assertEquals(1, ChatFiles.parse(mapOf("attachment" to file())).size)
    }

    @Test fun missingFieldsReadAsTheIphoneReadsThem() {
        val a = ChatFiles.parse(mapOf("attachment" to mapOf("url" to route, "name" to "  ", "kind" to "zip", "size" to "12")))[0]
        assertEquals("a file", a.name)
        assertEquals("other", a.kind)
        assertEquals("", a.type)
        assertNull(a.size)
        assertFalse(a.incomplete)
        assertTrue(ChatFiles.parse(mapOf("attachment" to file(incomplete = true)))[0].incomplete)
        assertEquals(2_516_582L, ChatFiles.parse(mapOf("attachment" to file(size = 2_516_582.0)))[0].size)
        assertNull(ChatFiles.parse(mapOf("attachment" to file(size = 1.5)))[0].size)
    }

    @Test fun aChatRowCarriesItsFiles() {
        val rows = io.kosmos.app.board.Chat.parseRows(listOf(
            mapOf("text" to "Q3.pdf", "from" to "dana", "at" to "2026-12-07T10:00:00Z", "attachment" to file()),
            mapOf("text" to "x", "from" to "dana", "at" to "2026-12-07T10:00:01Z", "attachment" to file(url = "/api/agents")),
            mapOf("text" to "plain", "from" to "dana", "at" to "2026-12-07T10:00:02Z"),
        ))
        assertEquals(listOf(id), rows[0].files.map { it.id })
        assertEquals(io.kosmos.app.board.Chat.WayThrough.ATTACHMENT, rows[0].wayThrough)
        // A file the board does not name by its own route is no card; the row keeps the computer line.
        assertTrue(rows[1].files.isEmpty())
        assertEquals(io.kosmos.app.board.Chat.WayThrough.ATTACHMENT, rows[1].wayThrough)
        assertTrue(rows[2].files.isEmpty())
    }

    // MARK: the request (Board.attachmentRequest, isBoardPath)

    @Test fun theRequestGoesToTheMacThroughItsSession() {
        val r = ChatFiles.attachmentRequest(mac, route, cookie)!!
        assertEquals("GET", r.method)
        assertEquals("https://studio.kosmosplus.com$route", r.url)
        assertEquals("__Host-kosmos_tunnel_session=$cookie", r.headers["Cookie"])
        assertEquals("same-origin", r.headers["Sec-Fetch-Site"])
    }

    @Test fun noRequestForAnotherPathOrWithNoSession() {
        assertNull(ChatFiles.attachmentRequest(mac, "/api/agents", cookie))
        assertNull(ChatFiles.attachmentRequest(mac, "https://x.example$route", cookie))
        assertNull(ChatFiles.attachmentRequest(mac, route, null))
        // Never to a Mac over plain http, whatever the phone allows: the session cookie would go out in the clear.
        assertNull(ChatFiles.attachmentRequest("http://studio.kosmosplus.com", route, cookie))
        assertNull(ChatFiles.attachmentRequest("studio.kosmosplus.com", route, cookie))
        assertFalse(ChatFiles.isBoardPath("/api/a/../b"))
        assertFalse(ChatFiles.isBoardPath("/api//x"))
        assertFalse(ChatFiles.isBoardPath("/api/a\\b"))
        assertFalse(ChatFiles.isBoardPath("/apix"))
        assertFalse(ChatFiles.isBoardPath("/api/attachment/x:y"))   // stricter than the iPhone: any colon
        assertTrue(ChatFiles.isBoardPath(route))
    }

    // MARK: what the card says (fileWord, sizeText, attachmentMeta, wordsShown)

    @Test fun theFileWordIsWhatAPersonCallsIt() {
        assertEquals("PDF", ChatFiles.fileWord("application/pdf; charset=x", "x", "other"))
        assertEquals("PDF", ChatFiles.fileWord("", "a.PDF", "other"))
        assertEquals("Word document", ChatFiles.fileWord("application/msword", "x", "other"))
        assertEquals("Excel spreadsheet", ChatFiles.fileWord("", "a.xlsx", "other"))
        assertEquals("PowerPoint", ChatFiles.fileWord("", "a.ppt", "other"))
        assertEquals("Image", ChatFiles.fileWord("image/png", "x", "other"))
        assertEquals("Image", ChatFiles.fileWord("", "x", "image"))
        assertEquals("CSV", ChatFiles.fileWord("text/plain", "a.csv", "text"))
        assertEquals("Text", ChatFiles.fileWord("", "a.md", "other"))
        assertEquals("Text", ChatFiles.fileWord("text/plain", "x", "other"))
        assertEquals("ZIP file", ChatFiles.fileWord("", "a.zip", "other"))
        assertEquals("File", ChatFiles.fileWord("", "x", "other"))
    }

    @Test fun sizesReadAsTheBoardSaysThem() {
        assertEquals("", ChatFiles.sizeText(null))
        assertEquals("", ChatFiles.sizeText(-1))
        assertEquals("1 byte", ChatFiles.sizeText(1))
        assertEquals("1023 bytes", ChatFiles.sizeText(1023))
        assertEquals("2 KB", ChatFiles.sizeText(1800))
        assertEquals("2.4 MB", ChatFiles.sizeText(2_516_582))
        // A negative size from the row is read as no size at all.
        assertEquals(null, ChatFiles.parse(mapOf("attachment" to file(size = -5)))[0].size)
        assertEquals(7L, ChatFiles.parse(mapOf("attachment" to file(size = 7.0)))[0].size)
    }

    @Test fun theMetaLineJoinsWordSizeAndTheCutShortNote() {
        val a = ChatFiles.parse(mapOf("attachment" to file()))[0]
        assertEquals("PDF · 2.4 MB", ChatFiles.attachmentMeta(a))
        assertEquals("PDF · 2.4 MB · incomplete upload, please send again", ChatFiles.attachmentMeta(a.copy(incomplete = true)))
        assertEquals("PDF", ChatFiles.attachmentMeta(a.copy(size = null)))
    }

    @Test fun wordsThatOnlyNameTheFilesAreNotDrawnTwice() {
        val files = ChatFiles.parse(mapOf("attachments" to listOf(file(name = "a.pdf"), file(name = "b.pdf"))))
        assertEquals("", ChatFiles.wordsShown(" a.pdf, b.pdf ", files))
        assertEquals("see a.pdf", ChatFiles.wordsShown("see a.pdf", files))
        assertEquals("a.pdf, b.pdf", ChatFiles.wordsShown("a.pdf, b.pdf", emptyList()))
    }

    // MARK: web pages and markup (isWebDocument, fileAnswerAccepted)

    @Test fun pagesAndMarkupAreWebDocumentsByNameOrType() {
        for (n in listOf("a.html", "a.HTM", "a.svg", "a.xml", "a.webarchive", "a.mhtml", "a.xhtml", "page.html."))
            assertTrue(n, ChatFiles.isWebDocument(n, "", lookup))
        for (t in listOf("text/html; charset=utf-8", ";;text/html", "image/svg+xml", "application/xml", "application/atom+xml"))
            assertTrue(t, ChatFiles.isWebDocument("x.dat", t, lookup))
        for (n in listOf("a.pdf", "a.png", "a.txt", "a.docx", "notes"))
            assertFalse(n, ChatFiles.isWebDocument(n, "", lookup))
        assertFalse(ChatFiles.isWebDocument("a.pdf", "application/pdf", lookup))
    }

    @Test fun aSignInPageIsNeverTakenForTheFile() {
        assertFalse(ChatFiles.fileAnswerAccepted(false, "text/html; charset=utf-8", "", lookup))
        assertFalse(ChatFiles.fileAnswerAccepted(false, "image/svg+xml", "attachment", lookup))
        assertTrue(ChatFiles.fileAnswerAccepted(false, "application/pdf", "", lookup))
        assertTrue(ChatFiles.fileAnswerAccepted(true, "text/html", " Attachment; filename=a.html", lookup))
        assertFalse(ChatFiles.fileAnswerAccepted(true, "text/html", "inline", lookup))
    }

    // MARK: the saved name (Board.savedName)

    @Test fun theSavedNameIsNeverAPathHiddenOrEmpty() {
        assertEquals("a-b-c.pdf", ChatFiles.savedName("a/b:c.pdf", "", lookup))
        assertEquals("secret.txt", ChatFiles.savedName("..secret.txt", "", lookup))
        assertEquals("page.html", ChatFiles.savedName("page.html\u0000", "", lookup))
        assertEquals("file", ChatFiles.savedName(" . ", "", lookup))
        assertEquals("file.pdf", ChatFiles.savedName("", "application/pdf", lookup))
        assertEquals("a‍b.txt", ChatFiles.savedName("a‍b‎.txt", "", lookup))
    }

    @Test fun anUnknownOrMissingExtensionTakesTheTypes() {
        assertEquals("report.pdf", ChatFiles.savedName("report", "application/pdf", lookup))
        assertEquals("Q3.final.pdf", ChatFiles.savedName("Q3.final", "application/pdf", lookup))
        assertEquals("Q3.final", ChatFiles.savedName("Q3.final", "", lookup))
        // The extension is kept lowercased (the FileProvider reads the type from it as written).
        assertEquals("a.pdf", ChatFiles.savedName("a.PDF", "image/png", lookup))
        assertEquals("Photo.jpg", ChatFiles.savedName("Photo.JPG", "", lookup))
    }

    @Test fun aLongNameGivenItsTypesExtensionStillFitsTwoHundredBytes() {
        val named = ChatFiles.savedName("a".repeat(250), "application/pdf", lookup)
        assertTrue(named, named.endsWith(".pdf"))
        assertEquals(200, named.toByteArray(Charsets.UTF_8).size)   // 196 bytes of name, then ".pdf"
        val wide = ChatFiles.savedName("日".repeat(100), "application/pdf", lookup)
        assertTrue(wide.endsWith(".pdf"))
        assertTrue(wide.toByteArray(Charsets.UTF_8).size <= 200)
        assertEquals("日".repeat(65) + ".pdf", wide)
    }

    @Test fun aLongNameIsCutByBytesAtAWholeCharacterKeepingItsExtension() {
        val long = ChatFiles.savedName("日".repeat(100) + ".pdf", "", lookup)
        assertTrue(long.endsWith(".pdf"))
        assertTrue(long.toByteArray(Charsets.UTF_8).size <= 200)
        assertEquals(65, long.removeSuffix(".pdf").length)   // 3 bytes each: 65 * 3 = 195 fits in 200 - 4
        val emoji = ChatFiles.savedName("👍🏽".repeat(40) + ".txt", "", lookup)
        assertEquals(0, emoji.removeSuffix(".txt").length % 4)   // never half a skin-toned thumb
    }

    @Test fun charactersKeepMarksTonesAndJoinedEmojiWhole() {
        assertEquals(listOf("é", "a"), ChatFiles.characters("éa"))
        assertEquals(listOf("👍🏽", "x"), ChatFiles.characters("👍🏽x"))
        val family = "👩‍👩‍👧"
        assertEquals(listOf(family, "!"), ChatFiles.characters("$family!"))
        assertEquals(listOf("❤️"), ChatFiles.characters("❤️"))
        assertEquals(listOf("a", "b"), ChatFiles.characters("ab"))
    }

    @Test fun aFlagIsOneCharacterAndTwoFlagsAreTwo() {
        val de = "🇩🇪"; val fr = "🇫🇷"
        assertEquals(listOf(de, fr), ChatFiles.characters(de + fr))
        assertEquals(listOf(de, "x"), ChatFiles.characters(de + "x"))
    }

    @Test fun anExtensionWhoseCaseChangesLengthIsKeptWhole() {
        // Locale.ROOT lowercases U+0130 to two chars; the stem is cut by the extension as written, so it stays whole.
        assertEquals("ab.i̇", ChatFiles.savedName("ab.İ", "", lookup))
    }

    // MARK: what the phone hands over, and as what (opensHere, isInstaller, intentType)

    @Test fun theTypeHandedOverIsTheSavedNamesNeverTheSenders() {
        assertEquals("application/pdf", ChatFiles.intentType("Q3.pdf", lookup))
        assertEquals("image/png", ChatFiles.intentType("a.PNG", lookup))
        assertEquals("application/octet-stream", ChatFiles.intentType("x.dat", lookup))
        assertEquals("application/octet-stream", ChatFiles.intentType("notes", lookup))
    }

    @Test fun onlyAWholeTwoHundredAnswerThatIsNotTheSignInPageIsTheFile() {
        val pdf = "application/pdf"
        val dl = "attachment; filename*=UTF-8''Q3.pdf"
        assertTrue(ChatFiles.answerIsTheFile(200, 10, pdf, dl, lookup))
        assertTrue(ChatFiles.answerIsTheFile(200, -1, pdf, dl, lookup))   // no declared length: capped while reading
        assertTrue(ChatFiles.answerIsTheFile(200, ChatFiles.maxFileBytes, pdf, dl, lookup))
        for (code in listOf(199, 201, 204, 206, 301, 302, 303, 307, 308, 401, 404, 500))
            assertFalse("$code", ChatFiles.answerIsTheFile(code, 10, pdf, dl, lookup))
        assertFalse(ChatFiles.answerIsTheFile(200, ChatFiles.maxFileBytes + 1, pdf, dl, lookup))
        // The gate's sign-in page, answered 200 for a file that is not a page.
        assertFalse(ChatFiles.answerIsTheFile(200, 10, "text/html; charset=utf-8", dl, lookup))
        // Not said to be a download: a page the gate or a proxy sends with another type is not the file.
        for (d in listOf("", "inline", "form-data; name=x"))
            assertFalse(d, ChatFiles.answerIsTheFile(200, 10, "text/plain", d, lookup))
        assertTrue(ChatFiles.answerIsTheFile(200, 10, pdf, "  Attachment", lookup))
    }

    @Test fun anAppPackageOrAWebPageIsNeverOpenedHere() {
        fun a(name: String, type: String = "") = ChatFiles.parse(mapOf("attachment" to file(name = name, type = type)))[0]
        assertFalse(ChatFiles.opensHere(a("tool.apk"), lookup))
        assertFalse(ChatFiles.opensHere(a("lib.jar"), lookup))
        // An extension not on the list that the phone takes for an installer's type.
        assertFalse(ChatFiles.opensHere(a("ca.crtx"), lookup))
        // Plain bytes by the phone's own answer is not a known type.
        assertFalse(ChatFiles.opensHere(a("blob.bin"), lookup))
        // Over the cap by the row's own size; at the cap it still opens.
        fun sized(n: Long) = ChatFiles.parse(mapOf("attachment" to file(name = "big.pdf", type = "", size = n)))[0]
        assertFalse(ChatFiles.opensHere(sized(ChatFiles.maxFileBytes + 1), lookup))
        assertTrue(ChatFiles.opensHere(sized(ChatFiles.maxFileBytes), lookup))
        assertEquals("application/octet-stream", ChatFiles.intentType("blob.bin", lookup))
        // Certificates, credentials and Wi-Fi setups go to a system installer.
        for (n in listOf("ca.crt", "ca.CER", "id.der", "id.pem", "me.p12", "me.pfx", "chain.p7b"))
            assertFalse(n, ChatFiles.opensHere(a(n), lookup))
        for (t in listOf("application/x-x509-ca-cert", "application/x-pkcs12", "application/x-wifi-config; x=1"))
            assertFalse(t, ChatFiles.opensHere(a("thing", t), lookup))
        assertFalse(ChatFiles.opensHere(a("tool.APKS"), lookup))
        assertFalse(ChatFiles.opensHere(a("x.dat", "application/vnd.android.package-archive"), lookup))
        assertFalse(ChatFiles.opensHere(a("page.html"), lookup))
        assertFalse(ChatFiles.opensHere(a("x.dat", "application/x-mimearchive"), lookup))
        assertFalse(ChatFiles.opensHere(a("report.pdf", "text/html"), lookup))
        assertTrue(ChatFiles.opensHere(a("report.pdf", "application/pdf"), lookup))
        // A saved name with no type the phone knows would go over as plain bytes: not opened here.
        assertFalse(ChatFiles.opensHere(a("x.dat", "application/octet-stream"), lookup))
        assertFalse(ChatFiles.opensHere(a("notes", ""), lookup))
        // ...unless the sender's type gives it an extension the phone knows (savedName adds it).
        assertTrue(ChatFiles.opensHere(a("notes", "text/plain"), lookup))
        assertTrue(ChatFiles.opensHere(a("photo.JPG"), lookup))
    }

    // MARK: one file at a time (FilesBubble.busy)

    @Test fun aTapDoesNothingWhileAFileIsOnItsWay() {
        assertTrue(ChatFiles.mayOpen(emptyMap()))
        assertTrue(ChatFiles.mayOpen(mapOf("a" to CardState.FAILED, "b" to CardState.READY)))
        assertFalse(ChatFiles.mayOpen(mapOf("a" to CardState.LOADING)))
    }
}
