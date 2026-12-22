package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#11726: every test file that resumes MainActivity (setup(), resume() or start() after buildActivity) uses
 * SignInOfflineRule, so none of them asks the real coordinator for the review door. Run from the app module (Gradle's
 * working directory for unit tests).
 */
class MainActivityTestsGoOfflineTest {
    private val starts = Regex("""buildActivity\(\s*MainActivity::class\.java[^)]*\)\s*\.\s*(setup|resume|start)\(""")

    @Test fun everyTestThatResumesTheAppGoesOffline() {
        val root = File("src/test/java")
        assertTrue("run from the app module: ${root.absolutePath}", root.isDirectory)
        val files = root.walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()
        val resuming = files.filter { starts.containsMatchIn(it.readText()) }
        assertTrue("finds this card's own test, so the pattern still matches", resuming.any { it.name == "MainActivityLeavesNoWorkTest.kt" })
        assertEquals("resume MainActivity without SignInOfflineRule", emptyList<String>(),
            resuming.filterNot { it.readText().contains("SignInOfflineRule()") }.map { it.name })
    }
}
