package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#8046, Kano's review of #10089: the chat's keyboard hold (ChatScreen.KeyboardLeftToTheChat) picks its window
 * mode by Android version, SDK_INT >= 35 standing in for "the app is drawn edge to edge". That holds only while the
 * app opts neither out of edge to edge on 15 nor into it earlier. This guard is a tripwire for the usual ways to
 * change either (the spellings in [optOut] and [optIn], in main and debug), so the hold is looked at again with them;
 * it is not a proof that nothing else can (a wrapper around enableEdgeToEdge, say). It also pins MainActivity's
 * declared keyboard mode (adjustResize), which the hold reads as the window's original and puts back when the chat
 * closes.
 */
class EdgeToEdgeGuardTest {
    private fun appDir(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            if (File(dir, MAIN_ACTIVITY).isFile) return dir
            if (File(dir, "android/app/$MAIN_ACTIVITY").isFile) return File(dir, "android/app")
            dir = dir.parentFile
        }
        error("no android/app above ${System.getProperty("user.dir")}")
    }

    /** In a theme or the manifest: the opt-out on 15, or drawing behind the bars below it. */
    private val optOut = Regex("""windowOptOutEdgeToEdgeEnforcement|windowTranslucentStatus|windowTranslucentNavigation""")
    /** In code: the calls and flags that can draw the window behind the bars (any setDecorFitsSystemWindows call
     *  counts, true included: a loud false alarm rather than a guess at its argument). */
    private val optIn = Regex(
        """\b(enableEdgeToEdge|setDecorFitsSystemWindows)\s*\(|SYSTEM_UI_FLAG_LAYOUT_(HIDE_NAVIGATION|FULLSCREEN|STABLE)\b""" +
            """|\bFLAG_(TRANSLUCENT_STATUS|TRANSLUCENT_NAVIGATION|LAYOUT_NO_LIMITS)\b"""
    )

    /**
     * Files that change edge to edge: an opt-out in resources or a manifest, or an opt-in call in code. Code is read
     * twice and either read counts: with strings and comments taken out ([withoutComments], which only guesses where a
     * string ends), and line by line, a hit on any line that is not a comment line and has no `//` before it. A wrong
     * guess in either read can only add a hit, never hide one the other sees.
     */
    fun changers(resources: Map<String, String>, code: Map<String, String>): List<String> {
        val res = resources.filterValues { optOut.containsMatchIn(it) }.keys
        val src = code.filterValues { optIn.containsMatchIn(withoutComments(it)) || codeLineHit(it) }.keys
        return (res + src).sorted()
    }

    private fun codeLineHit(code: String): Boolean = code.lines().any { line ->
        val hit = optIn.find(line) ?: return@any false
        val start = line.trimStart()
        !(start.startsWith("//") || start.startsWith("*") || start.startsWith("/*")) &&
            !line.substring(0, hit.range.first).contains("//")
    }

    @Test fun nothingChangesEdgeToEdge() {
        val app = appDir()
        // main and debug: the keyboard readings in the evidence are taken through the debug ChatFixtureActivity.
        val sets = listOf("main", "debug").map { File(app, "src/$it") }.filter { it.isDirectory }
        val resources = sets.flatMap { set ->
            File(set, "res").walkTopDown().filter { it.extension == "xml" }.toList() +
                listOf(File(set, "AndroidManifest.xml")).filter { it.isFile }
        }.associate { it.path to it.readText() }
        val code = sets.flatMap { set ->
            listOf("java", "kotlin").map { File(set, it) }.filter { it.isDirectory }
                .flatMap { dir -> dir.walkTopDown().filter { it.extension == "kt" || it.extension == "java" }.toList() }
        }.associate { it.path to it.readText() }
        assertTrue("found the resources", resources.size > 3)
        assertTrue("found the sources", code.size > 10)
        assertEquals(
            "edge to edge changed: look at ChatScreen.KeyboardLeftToTheChat's SDK_INT >= 35 again",
            emptyList<String>(), changers(resources, code),
        )
    }

    /**
     * Kotlin or Java source with its string literals emptied, then its block and line comments taken out, so a MIME
     * pattern with a slash and a star, or a URL's double slash, cannot start a comment. A Kotlin raw string is not
     * recognised: its body stays in, so a comment marker inside it is misread (the line-by-line read in [changers]
     * covers that).
     */
    fun withoutComments(code: String): String =
        code.replace(Regex(""""(?:\\.|[^"\\\n])*""""), "\"\"")
            .replace(Regex("""/\*[\s\S]*?\*/"""), "").replace(Regex("""//[^\n]*"""), "")

    /** Groovy (`targetSdk 36`) or Kotlin DSL (`targetSdk = 36`). */
    fun targetSdk(gradle: String): Int? = Regex("""targetSdk\s*=?\s*(\d+)""").find(gradle)?.groupValues?.get(1)?.toInt()

    /** Edge to edge is enforced from targetSdk 35 on Android 15; a lower target would undo the stand-in. */
    @Test fun theTargetKeepsEdgeToEdgeOn15() {
        val target = targetSdk(withoutComments(File(appDir(), "build.gradle").readText()))
        assertTrue("targetSdk $target", target != null && target >= 35)
    }

    /** MainActivity's own keyboard mode, as the manifest declares it (null when it declares none). */
    fun mainActivityKeyboardMode(manifest: String): String? {
        val activity = Regex("""<activity\b[^>]*android:name="\.?(?:io\.kosmos\.app\.)?MainActivity"[^>]*>""").find(manifest)?.value
            ?: error("no MainActivity in the manifest")
        return Regex("""android:windowSoftInputMode="([^"]*)"""").find(activity)?.groupValues?.get(1)
    }

    @Test fun mainActivityDeclaresAdjustResize() {
        assertEquals(
            "MainActivity's keyboard mode changed: look at ChatScreen.KeyboardLeftToTheChat's restore again",
            "adjustResize", mainActivityKeyboardMode(File(appDir(), "src/main/AndroidManifest.xml").readText()),
        )
    }

    @Test fun theGuardCanFail() {
        assertEquals(listOf("s.xml"), changers(mapOf("s.xml" to """<item name="android:windowOptOutEdgeToEdgeEnforcement">true</item>"""), emptyMap()))
        assertEquals(listOf("M.kt"), changers(emptyMap(), mapOf("M.kt" to "override fun onCreate() { enableEdgeToEdge() }")))
        assertEquals(listOf("W.kt"), changers(emptyMap(), mapOf("W.kt" to "WindowCompat.setDecorFitsSystemWindows(window, false)")))
        assertEquals("a comment is not a call", emptyList<String>(), changers(emptyMap(), mapOf("C.kt" to "// an enableEdgeToEdge( for earlier")))
        assertEquals("a trailing comment is not a call", emptyList<String>(),
            changers(emptyMap(), mapOf("T.kt" to "val x = 1 // then enableEdgeToEdge()")))
        assertEquals("a block comment is not a call", emptyList<String>(),
            changers(emptyMap(), mapOf("B.kt" to "/** enableEdgeToEdge()\n * below 15 */ val x = 1")))
        assertEquals(listOf("A.kt"), changers(emptyMap(), mapOf("A.kt" to "/* note */ enableEdgeToEdge()")))
        assertEquals("a string holding /* is not a comment", listOf("S.kt"), changers(emptyMap(),
            mapOf("S.kt" to "val t = \"image/*\"; enableEdgeToEdge(); val u = \"a*/b\"")))
        assertEquals("a raw string the string guess misreads still leaves the call seen", listOf("R.kt"),
            changers(emptyMap(), mapOf("R.kt" to "val s = \"\"\"\n  /* not a comment\n\"\"\"\nenableEdgeToEdge()\nval t = 1 // */")))
        assertEquals("a URL is not a comment", listOf("U.kt"),
            changers(emptyMap(), mapOf("U.kt" to "load(\"https://x\"); enableEdgeToEdge()")))
        assertEquals(listOf("F.kt"), changers(emptyMap(), mapOf("F.kt" to "flags = View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION")))
        for (flag in listOf("FLAG_TRANSLUCENT_STATUS", "FLAG_TRANSLUCENT_NAVIGATION", "FLAG_LAYOUT_NO_LIMITS"))
            assertEquals(flag, listOf("W.kt"), changers(emptyMap(), mapOf("W.kt" to "window.addFlags(WindowManager.LayoutParams.$flag)")))
        assertEquals(listOf("t.xml"), changers(mapOf("t.xml" to """<item name="android:windowTranslucentNavigation">true</item>"""), emptyMap()))
        assertEquals(34, targetSdk("defaultConfig {\n        targetSdk 34\n}"))
        assertEquals(35, targetSdk("defaultConfig {\n        targetSdk = 35\n}"))
        assertEquals("a comment above is not the target", 36,
            targetSdk(withoutComments("// targetSdk 34 was the old one\ndefaultConfig {\n        targetSdk 36\n}")))
        assertEquals(null, mainActivityKeyboardMode("<activity android:name=\".MainActivity\" android:exported=\"true\">"))
        assertEquals("adjustPan", mainActivityKeyboardMode(
            "<activity android:name=\"io.kosmos.app.MainActivity\"\n android:windowSoftInputMode=\"adjustPan\">"))
    }

    private companion object {
        const val MAIN_ACTIVITY = "src/main/java/io/kosmos/app/MainActivity.kt"
    }
}
