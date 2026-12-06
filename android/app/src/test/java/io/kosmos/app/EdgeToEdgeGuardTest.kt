package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#8046, Kano's review of #10089: the chat's keyboard hold (ChatScreen.KeyboardLeftToTheChat) picks its window
 * mode by Android version, SDK_INT >= 35 standing in for "the app is drawn edge to edge". That holds only while the
 * app opts neither out of edge to edge on 15 nor into it earlier. This guard fails if either changes, so the hold is
 * looked at again with it.
 */
class EdgeToEdgeGuardTest {
    private fun appDir(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            File(dir, "src/main").takeIf { File(it, "java").isDirectory }?.let { return dir }
            File(dir, "android/app/src/main").takeIf { File(it, "java").isDirectory }?.let { return File(dir, "android/app") }
            dir = dir.parentFile
        }
        error("no android/app above ${System.getProperty("user.dir")}")
    }

    private val optOut = Regex("""windowOptOutEdgeToEdgeEnforcement""")
    private val optIn = Regex("""\b(enableEdgeToEdge|setDecorFitsSystemWindows)\s*\(""")

    /** Files that change edge to edge: an opt-out in resources or the manifest, or an opt-in call in code. */
    fun changers(resources: Map<String, String>, code: Map<String, String>): List<String> {
        val res = resources.filterValues { optOut.containsMatchIn(it) }.keys
        val src = code.filterValues { text ->
            val lines = text.lines().filterNot { it.trimStart().startsWith("//") || it.trimStart().startsWith("*") }
            optIn.containsMatchIn(lines.joinToString("\n"))
        }.keys
        return (res + src).sorted()
    }

    @Test fun nothingChangesEdgeToEdge() {
        val app = appDir()
        val resources = (File(app, "src/main/res").walkTopDown().filter { it.extension == "xml" } +
            sequenceOf(File(app, "src/main/AndroidManifest.xml"))).associate { it.path to it.readText() }
        val code = File(app, "src/main/java").walkTopDown().filter { it.extension == "kt" || it.extension == "java" }
            .associate { it.path to it.readText() }
        assertTrue("found the resources", resources.size > 3)
        assertTrue("found the sources", code.size > 10)
        assertEquals(
            "edge to edge changed: look at ChatScreen.KeyboardLeftToTheChat's SDK_INT >= 35 again",
            emptyList<String>(), changers(resources, code),
        )
    }

    /** Edge to edge is enforced from targetSdk 35 on Android 15; a lower target would undo the stand-in. */
    @Test fun theTargetKeepsEdgeToEdgeOn15() {
        val gradle = File(appDir(), "build.gradle").readText()
        val target = Regex("""targetSdk\s+(\d+)""").find(gradle)?.groupValues?.get(1)?.toInt()
        assertTrue("targetSdk $target", target != null && target >= 35)
    }

    @Test fun theGuardCanFail() {
        assertEquals(listOf("s.xml"), changers(mapOf("s.xml" to """<item name="android:windowOptOutEdgeToEdgeEnforcement">true</item>"""), emptyMap()))
        assertEquals(listOf("M.kt"), changers(emptyMap(), mapOf("M.kt" to "override fun onCreate() { enableEdgeToEdge() }")))
        assertEquals(listOf("W.kt"), changers(emptyMap(), mapOf("W.kt" to "WindowCompat.setDecorFitsSystemWindows(window, false)")))
        assertEquals("a comment is not a call", emptyList<String>(), changers(emptyMap(), mapOf("C.kt" to "// an enableEdgeToEdge( for earlier")))
    }
}
