package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#11726: every test file that names MainActivity and starts an activity (buildActivity, setupActivity,
 * ActivityScenario, launchActivity, createAndroidComposeRule) registers SignInOfflineRule with @get:Rule or @Rule. It
 * asks for the rule even where the activity is only created, which never composes: a cheap rule beats a guard that has
 * to know which lifecycle steps compose. Runs from the app module (Gradle's working directory for unit tests).
 */
class MainActivityTestsGoOfflineTest {
    private val launches = Regex("""\b(buildActivity|setupActivity|launchActivity)\(|\bActivityScenario\b|\bcreateAndroidComposeRule\b""")
    private val registered = Regex("""@(get:)?Rule\s+val\s+\w+\s*=\s*SignInOfflineRule\(\)""")

    @Test fun everyTestThatStartsTheAppRegistersTheRule() {
        val root = File("src/test/java")
        assertTrue("run from the app module: ${root.absolutePath}", root.isDirectory)
        val starting = root.walkTopDown().filter { it.isFile && it.extension == "kt" && it.name != "MainActivityTestsGoOfflineTest.kt" }
            .filter { f -> f.readText().let { it.contains("MainActivity::class") && launches.containsMatchIn(it) } }.toList()
        assertTrue("finds both known files, so the match still works: ${starting.map { it.name }}",
            starting.map { it.name }.containsAll(listOf("MainActivityLeavesNoWorkTest.kt", "OldHandoffNonceTest.kt")))
        assertEquals("start MainActivity without registering SignInOfflineRule", emptyList<String>(),
            starting.filterNot { registered.containsMatchIn(it.readText()) }.map { it.name })
    }
}
