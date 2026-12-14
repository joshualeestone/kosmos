package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#8046 (shell-to-main review, iteration 7): the embedded (?U) flag, and Pattern.UNICODE_CHARACTER_CLASS, widen
 * `\s` and `\w` on a desktop JVM, so every JVM test passes, and are a syntax error on Android's ICU regex engine, which
 * crashes the app on a device. The chat hit it once and Rooms.flat a second time. No code under src/main may use them;
 * comments that name the flag (to warn about it) are not code.
 */
class RegexFlagGuardTest {
    private fun srcMain(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            File(dir, "src/main/java").takeIf { it.isDirectory }?.let { return it }
            File(dir, "android/app/src/main/java").takeIf { it.isDirectory }?.let { return it }
            dir = dir.parentFile
        }
        error("no src/main/java above ${System.getProperty("user.dir")}")
    }

    /** The code part of each line (a line comment, and a line inside a block comment, dropped), as "file:line: text". */
    fun offending(files: Map<String, String>): List<String> = files.flatMap { (path, text) ->
        var inBlock = false
        text.lines().mapIndexedNotNull { i, raw ->
            var line = raw
            if (inBlock) {
                val end = line.indexOf("*/")
                if (end < 0) return@mapIndexedNotNull null
                line = line.substring(end + 2); inBlock = false
            }
            val start = line.indexOf("/*")
            if (start >= 0 && line.indexOf("*/", start) < 0) { inBlock = true; line = line.substring(0, start) }
            val code = line.substringBefore("//").trim()
            if (code.contains("(?U)") || code.contains("UNICODE_CHARACTER_CLASS")) "${File(path).name}:${i + 1}: ${raw.trim()}" else null
        }
    }

    @Test fun noCodeUsesTheUnicodeRegexFlag() {
        val files = srcMain().walkTopDown().filter { it.extension == "kt" || it.extension == "java" }
            .associate { it.path to it.readText() }
        assertTrue("found the sources", files.size > 10)
        assertEquals(emptyList<String>(), offending(files))
    }

    @Test fun controls() {
        assertEquals(1, offending(mapOf("a/X.kt" to """val r = Regex("(?U)\\s+")""")).size)
        assertEquals(1, offending(mapOf("a/X.kt" to "Pattern.compile(p, Pattern.UNICODE_CHARACTER_CLASS)")).size)
        assertEquals(0, offending(mapOf("a/X.kt" to "// the (?U) flag crashes ICU")).size)
        assertEquals(0, offending(mapOf("a/X.kt" to "/** a doc\n *  regex: the (?U) flag\n */\nval x = 1")).size)
    }
}
