package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#8046, Liu Kang's review of #10041 against #10090: a WebView keeps ONE chrome client, and a second
 * `webChromeClient =` silently replaces the first. The attach slice's client (the file chooser) and the text size
 * slice's (the load progress) merged with no conflict into two assignments, the second won, and attach did nothing.
 * So the app assigns it exactly once, and that one is the remembered client that carries both. The JVM cannot open a
 * file chooser, so this pins the wiring by reading the sources; FileChooserLogicTest and BoardTextSizeScriptTest pin
 * the logic.
 */
class ChromeClientGuardTest {
    private fun srcMain(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            File(dir, "src/main/java").takeIf { it.isDirectory }?.let { return it }
            File(dir, "android/app/src/main/java").takeIf { it.isDirectory }?.let { return it }
            dir = dir.parentFile
        }
        error("no src/main/java above ${System.getProperty("user.dir")}")
    }

    /** Every assignment of a WebView's chrome client in [files], as "file: line". Clearing it to null (a released
     *  WebView, so no callback reaches a composition that left) sets no client, so it is not one. */
    fun assignments(files: Map<String, String>): List<String> = files.flatMap { (path, text) ->
        text.lines().filter { Regex("""(\.|^|\s)webChromeClient\s*=[^=]""").containsMatchIn(it) || it.contains("setWebChromeClient(") }
            .filterNot { Regex("""webChromeClient\s*=\s*null\s*$""").containsMatchIn(it.trim()) || it.contains("setWebChromeClient(null)") }
            .map { File(path).name + ": " + it.trim() }
    }

    @Test fun clearingTheClientIsNotASecondOneButASecondClientStillIs() {
        val f = "a/X.kt"
        assertEquals(emptyList<String>(), assignments(mapOf(f to "w.webChromeClient = null\nw.setWebChromeClient(null)")))
        assertEquals(listOf("X.kt: w.webChromeClient = other"), assignments(mapOf(f to "w.webChromeClient = other")))
        assertEquals(listOf("X.kt: w.webChromeClient = nullSafeClient"), assignments(mapOf(f to "w.webChromeClient = nullSafeClient")))
    }

    private fun sources() = srcMain().walkTopDown().filter { it.extension == "kt" || it.extension == "java" }
        .associate { it.path to it.readText() }

    @Test fun theWebViewGetsExactlyOneChromeClientTheRememberedOne() {
        val files = sources()
        assertTrue("found the sources", files.size > 10)
        assertEquals("one assignment, the remembered client", listOf("MainActivity.kt: webChromeClient = chromeClient"), assignments(files))
        val main = files.entries.first { it.key.endsWith("MainActivity.kt") }.value
        assertTrue("the remembered client is the one assigned, with the progress for text size",
            main.contains("val chromeClient = rememberBoardChromeClient { p -> textSizeScript?.progressed(p, currentTextSize) }"))
    }

    @Test fun theRememberedClientCarriesTheFileChooserAndTheProgress() {
        val client = sources().entries.first { it.key.endsWith("BoardChromeClient.kt") }.value
        val remembered = client.substringAfter("fun rememberBoardChromeClient(").substringBefore("\n}\n")
        assertTrue("it extends the progress and dialog base", remembered.contains("object : BoardChromeClient({ p -> progress(p) })"))
        assertTrue("and keeps the attach slice's file chooser", remembered.contains("override fun onShowFileChooser("))
    }

    @Test fun theGuardCanFail() {
        assertEquals("CONTROL: two assignments are both seen", 2, assignments(mapOf(
            "a.kt" to "webChromeClient = one\n        webChromeClient = BoardChromeClient { }",
        )).size)
        assertEquals("CONTROL: the Java setter counts", 1, assignments(mapOf("b.java" to "web.setWebChromeClient(c);")).size)
        assertEquals("a comparison is not an assignment", 0, assignments(mapOf("c.kt" to "if (webChromeClient == null) {}")).size)
    }
}
