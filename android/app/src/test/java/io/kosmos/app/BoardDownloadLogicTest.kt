package io.kosmos.app

import io.kosmos.app.board.ChatFiles
import io.kosmos.app.shell.BoardDownload
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * kosmos#10666: which board downloads the app fetches, and the name it saves them under. Plain JVM. Each refusal
 * sits beside an accepted neighbour that differs in that one thing, so a rule that refused everything (or nothing)
 * cannot pass.
 */
class BoardDownloadLogicTest {

    private val page = "https://studio.kosmosplus.com/#/agent/ada"
    private val coordinator = "login.kosmosplus.com"
    private fun t(url: String, pageUrl: String? = page) = BoardDownload.target(url, pageUrl, coordinator)

    /** A fixed MIME map, as the phone's would answer for these. */
    private val mime = object : ChatFiles.MimeLookup {
        private val types = mapOf("pdf" to "application/pdf", "html" to "text/html", "apk" to "application/vnd.android.package-archive",
            "png" to "image/png", "zip" to "application/zip")
        override fun typeFor(ext: String): String? = types[ext.lowercase()]
        override fun extFor(type: String): String? = types.entries.firstOrNull { it.value == type }?.key
    }

    @Test fun eachBoardRouteOnThePagesComputerIsFetched() {
        val m = "https://studio.kosmosplus.com"
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/files/download?name=notes%2Fa.pdf"),
            t("$m/api/agent/ada/files/download?name=notes%2Fa.pdf"))
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/files/download-folder?dir=notes"), t("$m/api/agent/ada/files/download-folder?dir=notes"))
        assertEquals(BoardDownload.Target(m, "/api/project/p1/file-download?name=a.csv"), t("$m/api/project/p1/file-download?name=a.csv"))
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/export"), t("$m/api/agent/ada/export"))
        assertEquals(BoardDownload.Target(m, "/api/attachment/0123456789abcdef01234567"), t("$m/api/attachment/0123456789abcdef01234567"))
        assertEquals(BoardDownload.Target(m, "/api/diagnostics"), t("$m/api/diagnostics"))
        assertNull("the whole-account export is not fetched in the app", t("$m/api/export/download"))
    }

    @Test fun anotherComputerOrSiteIsNot() {
        val ok = "https://studio.kosmosplus.com/api/agent/ada/export"
        assertEquals("control", BoardDownload.Target("https://studio.kosmosplus.com", "/api/agent/ada/export"), t(ok))
        assertNull("another host", t("https://other.kosmosplus.com/api/agent/ada/export"))
        assertNull("another port", t("https://studio.kosmosplus.com:8443/api/agent/ada/export"))
        assertNull("no page", t(ok, pageUrl = null))
        assertNull("page on another computer", t(ok, pageUrl = "https://other.kosmosplus.com/"))
        assertNull("page on the coordinator", t("https://login.kosmosplus.com/api/agent/ada/export", pageUrl = "https://login.kosmosplus.com/"))
        assertNull("page outside the relay domain", t("https://studio.example.com/api/agent/ada/export", pageUrl = "https://studio.example.com/"))
        // Case and the default port do not make another computer.
        assertEquals(BoardDownload.Target("https://studio.kosmosplus.com", "/api/agent/ada/export"),
            t("https://STUDIO.kosmosplus.com:443/api/agent/ada/export"))
    }

    @Test fun onlyHttpsAndNoUserInfo() {
        assertNull("http download", t("http://studio.kosmosplus.com/api/agent/ada/export"))
        assertNull("http page", t("https://studio.kosmosplus.com/api/agent/ada/export", pageUrl = "http://studio.kosmosplus.com/"))
        assertNull("blob", t("blob:https://studio.kosmosplus.com/0f2c"))
        assertNull("data", t("data:text/plain;base64,aGk="))
        assertNull("user info", t("https://x@studio.kosmosplus.com/api/agent/ada/export"))
    }

    @Test fun onlyTheBoardsDownloadRoutes() {
        val m = "https://studio.kosmosplus.com"
        assertNull("a page route", t("$m/api/status"))
        assertNull("a route with more after it", t("$m/api/agent/ada/files/download/x"))
        assertNull("an attachment id of the wrong length", t("$m/api/attachment/0123"))
        assertNull("dot segments", t("$m/api/agent/../files/download"))
        assertNull("an escaped dot segment", t("$m/api/agent/%2e%2e/files/download"))
        assertNull("an escaped slash in a name", t("$m/api/agent/a%2Fb/files/download"))
        assertEquals("the same name unescaped", BoardDownload.Target(m, "/api/agent/ab/files/download"), t("$m/api/agent/ab/files/download"))
        assertNull("a check=1 look", t("$m/api/agent/ada/files/download?check=1&name=a"))
        assertNull("check=1 spelled %31", t("$m/api/agent/ada/files/download?check=%31&name=a"))
        assertNull("check spelled %63heck", t("$m/api/agent/ada/files/download?%63heck=1&name=a"))
        assertEquals("check=10 is not a look", BoardDownload.Target(m, "/api/agent/ada/files/download?check=10&name=a"),
            t("$m/api/agent/ada/files/download?check=10&name=a"))
    }

    @Test fun theDownloadKeyIsDropped() {
        val m = "https://studio.kosmosplus.com"
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/files/download?name=a"), t("$m/api/agent/ada/files/download?name=a&bdl=" + "a".repeat(64)))
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/export"), t("$m/api/agent/ada/export?bdl=" + "b".repeat(64)))
        assertEquals("the key's name escaped is still the key", BoardDownload.Target(m, "/api/agent/ada/export"), t("$m/api/agent/ada/export?%62dl=" + "c".repeat(64)))
        assertEquals("bdlx is not the key", BoardDownload.Target(m, "/api/agent/ada/export?bdlx=1"), t("$m/api/agent/ada/export?bdlx=1"))
    }

    @Test fun theNameComesFromTheAnswerThenTheLink() {
        val u = "https://studio.kosmosplus.com/api/agent/ada/files/download?name=notes%2Fplan+v2%2B.pdf"
        assertEquals("filename* first", "Q3 report.pdf", BoardDownload.name(u, "attachment; filename*=UTF-8''Q3%20report.pdf"))
        assertEquals("then filename", "a.zip", BoardDownload.name(u, "attachment; filename=\"a.zip\""))
        assertEquals("both: filename* wins", "b c.txt", BoardDownload.name(u, "attachment; filename=\"b_c.txt\"; filename*=UTF-8''b%20c.txt"))
        assertEquals("no disposition: the link's name, last part; + is a space, %2B a plus", "plan v2+.pdf", BoardDownload.name(u, null))
        assertEquals("filename* keeps a literal +", "a+b.pdf", BoardDownload.name(u, "attachment; filename*=UTF-8''a+b.pdf"))
        assertEquals("a path in the disposition: last part", "x.txt", BoardDownload.name(u, "attachment; filename*=UTF-8''a%2F..%2Fx.txt"))
        assertEquals("no name anywhere: the address", "export", BoardDownload.name("https://studio.kosmosplus.com/api/agent/ada/export", ""))
        assertEquals("nothing at all", "download", BoardDownload.name("not a url", null))
    }

    @Test fun theChatsRuleForWhatIsHandedOver() {
        assertNull("a PDF", BoardDownload.refusal("q3.pdf", "application/octet-stream", 1000, mime))
        assertNull("a picture, no length", BoardDownload.refusal("a.png", "image/png", null, mime))
        assertEquals("a web page, though the server says octet-stream", BoardDownload.notOnPhoneLine,
            BoardDownload.refusal("page.html", "application/octet-stream", 1000, mime))
        assertEquals("markup by type", BoardDownload.notOnPhoneLine, BoardDownload.refusal("x.pdf", "text/html", 1000, mime))
        assertEquals("an app package", BoardDownload.notOnPhoneLine, BoardDownload.refusal("tool.apk", "application/octet-stream", 1000, mime))
        assertEquals("a type the phone does not know", BoardDownload.notOnPhoneLine, BoardDownload.refusal("data.qqq", "application/octet-stream", 1000, mime))
        assertEquals("over the cap", BoardDownload.tooBigLine, BoardDownload.refusal("big.zip", "application/zip", ChatFiles.maxFileBytes + 1, mime))
        assertNull("at the cap", BoardDownload.refusal("big.zip", "application/zip", ChatFiles.maxFileBytes, mime))
    }

    /** prepare is what start() asks: the refusal is asked of the SAVED name, from the answer's disposition. */
    @Test fun prepareAsksTheRuleOfTheSavedName() {
        val u = "https://studio.kosmosplus.com/api/agent/ada/files/download?name=notes.pdf"
        assertEquals(BoardDownload.Prepared("q3.pdf", null),
            BoardDownload.prepare(u, "attachment; filename*=UTF-8''q3.pdf", "application/octet-stream", 1000, mime))
        // The link says .pdf, the answer says .html: the saved name is the answer's, and it is refused.
        assertEquals(BoardDownload.notOnPhoneLine,
            BoardDownload.prepare(u, "attachment; filename*=UTF-8''page.html", "application/octet-stream", 1000, mime).refusal)
        assertEquals("length unknown (-1) is not over the cap", null,
            BoardDownload.prepare(u, "attachment; filename*=UTF-8''q3.pdf", "application/octet-stream", -1, mime).refusal)
        assertEquals(BoardDownload.tooBigLine,
            BoardDownload.prepare(u, "attachment; filename*=UTF-8''q3.pdf", "application/octet-stream", ChatFiles.maxFileBytes + 1, mime).refusal)
    }

    /** The agent export (server.js: "<agent>.agent.md", text/markdown) and diagnostics ("kosmos-diagnostics-<day>.json",
     *  application/json) open only on a phone whose MIME map knows md and json: on one that does not (older Android), the
     *  chat's rule refuses them, by design, as it would the same chat attachment. */
    @Test fun theExportAndDiagnosticsOpenOnlyWhereThePhoneKnowsTheirType() {
        val m = "https://studio.kosmosplus.com"
        val export = "attachment; filename=\"ada.agent.md\"; filename*=UTF-8''ada.agent.md"
        val diag = "attachment; filename=\"kosmos-diagnostics-2026-12-10.json\""
        val knows = object : ChatFiles.MimeLookup {
            override fun typeFor(ext: String): String? = mapOf("md" to "text/markdown", "json" to "application/json")[ext]
            override fun extFor(type: String): String? = null
        }
        assertEquals(BoardDownload.Prepared("ada.agent.md", null), BoardDownload.prepare("$m/api/agent/ada/export", export, "text/markdown", 900, knows))
        assertEquals(BoardDownload.Prepared("kosmos-diagnostics-2026-12-10.json", null),
            BoardDownload.prepare("$m/api/diagnostics", diag, "application/json", 900, knows))
        assertEquals("a phone that does not know md", BoardDownload.notOnPhoneLine,
            BoardDownload.prepare("$m/api/agent/ada/export", export, "text/markdown", 900, mime).refusal)
        assertEquals("a phone that does not know json", BoardDownload.notOnPhoneLine,
            BoardDownload.prepare("$m/api/diagnostics", diag, "application/json", 900, mime).refusal)
    }

    @Test fun aFailureSaysNoAppOnlyWhenThatIsWhy() {
        assertEquals(io.kosmos.app.board.ChatFiles.noAppLine, BoardDownload.failedSaid(io.kosmos.app.board.ChatFiles.noAppLine))
        assertEquals("the chat's tap-again line is not said", BoardDownload.failedLine, BoardDownload.failedSaid(io.kosmos.app.board.ChatFiles.failedLine))
        assertEquals(BoardDownload.failedLine, BoardDownload.failedSaid(null))
        assertEquals("arrived off screen", BoardDownload.backgroundLine, BoardDownload.failedSaid(io.kosmos.app.board.ChatFiles.failedLine, fetched = true, onScreen = false))
        assertEquals("not fetched, off screen", BoardDownload.failedLine, BoardDownload.failedSaid(io.kosmos.app.board.ChatFiles.failedLine, fetched = false, onScreen = false))
        assertEquals("fetched, on screen, then failed", BoardDownload.notOpenedLine, BoardDownload.failedSaid(io.kosmos.app.board.ChatFiles.failedLine, fetched = true, onScreen = true))
        assertEquals("no app wins", io.kosmos.app.board.ChatFiles.noAppLine, BoardDownload.failedSaid(io.kosmos.app.board.ChatFiles.noAppLine, fetched = true, onScreen = false))
    }

    /** The routes fetched here and the routes deliberately not fetched are, together, exactly the routes server.js keys
     *  downloads for (DL_KEY_ROUTES, read from server.js itself). */
    @Test fun everyServerDownloadRouteIsFetched() {
        var dir: java.io.File? = java.io.File("").absoluteFile
        while (dir != null && !java.io.File(dir, "server.js").isFile) dir = dir.parentFile
        val js = java.io.File(requireNotNull(dir) { "server.js not found above the test's folder" }, "server.js").readText()
        val block = requireNotNull(Regex("""const DL_KEY_ROUTES = \[(.*?)\];""", RegexOption.DOT_MATCHES_ALL).find(js)) { "DL_KEY_ROUTES not found" }
        val server = Regex("""/(\^.*?\$)/,""").findAll(block.groupValues[1]).map { it.groupValues[1].replace("\\/", "/") }.toList()
        assertEquals("server.js lists six routes (a parse that lost one would pass below)", 6, server.size)
        val app = BoardDownload.routes.map { it.pattern }
        val skipped = BoardDownload.notFetched.map { it.pattern }
        assertEquals("fetched or skipped, each server route once", server.sorted(), (app + skipped).sorted())
    }
}
