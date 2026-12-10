package io.kosmos.app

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

    private val page = "https://mac1.example.com/#/agent/ada"
    private fun t(url: String, pageUrl: String? = page) = BoardDownload.target(url, pageUrl)

    @Test fun eachBoardRouteOnThePagesComputerIsFetched() {
        val m = "https://mac1.example.com"
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/files/download?name=notes%2Fa.pdf"),
            t("$m/api/agent/ada/files/download?name=notes%2Fa.pdf"))
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/files/download-folder?dir=notes"), t("$m/api/agent/ada/files/download-folder?dir=notes"))
        assertEquals(BoardDownload.Target(m, "/api/project/p1/file-download?name=a.csv"), t("$m/api/project/p1/file-download?name=a.csv"))
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/export"), t("$m/api/agent/ada/export"))
        assertEquals(BoardDownload.Target(m, "/api/attachment/0123456789abcdef01234567"), t("$m/api/attachment/0123456789abcdef01234567"))
        assertEquals(BoardDownload.Target(m, "/api/diagnostics"), t("$m/api/diagnostics"))
        assertEquals(BoardDownload.Target(m, "/api/export/download"), t("$m/api/export/download"))
    }

    @Test fun anotherComputerOrSiteIsNot() {
        val ok = "https://mac1.example.com/api/agent/ada/export"
        assertEquals("control", BoardDownload.Target("https://mac1.example.com", "/api/agent/ada/export"), t(ok))
        assertNull("another host", t("https://mac2.example.com/api/agent/ada/export"))
        assertNull("another port", t("https://mac1.example.com:8443/api/agent/ada/export"))
        assertNull("no page", t(ok, pageUrl = null))
        assertNull("page on another host", t(ok, pageUrl = "https://other.example.com/"))
        // Case and the default port do not make another computer.
        assertEquals(BoardDownload.Target("https://mac1.example.com", "/api/agent/ada/export"),
            t("https://MAC1.example.com:443/api/agent/ada/export"))
    }

    @Test fun onlyHttpsAndNoUserInfo() {
        assertNull("http", t("http://mac1.example.com/api/agent/ada/export", pageUrl = "http://mac1.example.com/"))
        assertNull("blob", t("blob:https://mac1.example.com/0f2c"))
        assertNull("data", t("data:text/plain;base64,aGk="))
        assertNull("user info", t("https://x@mac1.example.com/api/agent/ada/export"))
    }

    @Test fun onlyTheBoardsDownloadRoutes() {
        val m = "https://mac1.example.com"
        assertNull("a page route", t("$m/api/status"))
        assertNull("a route with more after it", t("$m/api/agent/ada/files/download/x"))
        assertNull("an attachment id of the wrong length", t("$m/api/attachment/0123"))
        assertNull("dot segments", t("$m/api/agent/../files/download"))
        assertNull("a check=1 look", t("$m/api/agent/ada/files/download?check=1&name=a"))
        assertEquals("check=10 is not a look", BoardDownload.Target(m, "/api/agent/ada/files/download?check=10&name=a"),
            t("$m/api/agent/ada/files/download?check=10&name=a"))
    }

    @Test fun theDownloadKeyIsDropped() {
        val m = "https://mac1.example.com"
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/files/download?name=a"), t("$m/api/agent/ada/files/download?name=a&bdl=" + "a".repeat(64)))
        assertEquals(BoardDownload.Target(m, "/api/agent/ada/export"), t("$m/api/agent/ada/export?bdl=" + "b".repeat(64)))
        assertEquals("bdlx is not the key", BoardDownload.Target(m, "/api/agent/ada/export?bdlx=1"), t("$m/api/agent/ada/export?bdlx=1"))
    }

    @Test fun theNameComesFromTheAnswerThenTheLink() {
        val u = "https://mac1.example.com/api/agent/ada/files/download?name=notes%2Fplan+v2.pdf"
        assertEquals("filename* first", "Q3 report.pdf", BoardDownload.name(u, "attachment; filename*=UTF-8''Q3%20report.pdf"))
        assertEquals("then filename", "a.zip", BoardDownload.name(u, "attachment; filename=\"a.zip\""))
        assertEquals("both: filename* wins", "b c.txt", BoardDownload.name(u, "attachment; filename=\"b_c.txt\"; filename*=UTF-8''b%20c.txt"))
        assertEquals("no disposition: the link's name, last part, + kept", "plan+v2.pdf", BoardDownload.name(u, null))
        assertEquals("a path in the disposition: last part", "x.txt", BoardDownload.name(u, "attachment; filename*=UTF-8''a%2F..%2Fx.txt"))
        assertEquals("no name anywhere: the address", "export", BoardDownload.name("https://mac1.example.com/api/agent/ada/export", ""))
        assertEquals("nothing at all", "download", BoardDownload.name("not a url", null))
    }

    @Test fun aFailureSaysNoAppOnlyWhenThatIsWhy() {
        assertEquals(io.kosmos.app.board.ChatFiles.noAppLine, BoardDownload.failedSaid(io.kosmos.app.board.ChatFiles.noAppLine))
        assertEquals("the chat's tap-again line is not said", BoardDownload.failedLine, BoardDownload.failedSaid(io.kosmos.app.board.ChatFiles.failedLine))
        assertEquals(BoardDownload.failedLine, BoardDownload.failedSaid(null))
    }

    /** Every route server.js keys downloads for (DL_KEY_ROUTES, read from server.js itself) is fetched here. The app may
     *  list one this branch's server.js does not yet have (kosmos#10088's export, on main), never the other way. */
    @Test fun everyServerDownloadRouteIsFetched() {
        var dir: java.io.File? = java.io.File("").absoluteFile
        while (dir != null && !java.io.File(dir, "server.js").isFile) dir = dir.parentFile
        val js = java.io.File(requireNotNull(dir) { "server.js not found above the test's folder" }, "server.js").readText()
        val block = requireNotNull(Regex("""const DL_KEY_ROUTES = \[(.*?)\];""", RegexOption.DOT_MATCHES_ALL).find(js)) { "DL_KEY_ROUTES not found" }
        val server = Regex("""/(\^.*?\$)/,""").findAll(block.groupValues[1]).map { it.groupValues[1].replace("\\/", "/") }.toList()
        assertEquals("server.js lists its five routes at least (a parse that found none would pass below)", true, server.size >= 5)
        val app = BoardDownload.routes.map { it.pattern }
        assertEquals("missing here", emptyList<String>(), server.filterNot { it in app })
    }
}
