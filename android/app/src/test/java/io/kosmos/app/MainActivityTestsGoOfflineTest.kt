package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#11726: every test file that starts MainActivity (it names `MainActivity::class` or `<MainActivity>` and calls
 * buildActivity, setupActivity, launchActivity, ActivityScenario or createAndroidComposeRule), or draws
 * NativeSignInScreen or BoardApp, registers SignInOfflineRule with `@get:Rule` or `@JvmField @Rule` on a line that is
 * not a comment. A file that only creates the activity is asked for the rule too: a cheap rule beats a check that has
 * to know which lifecycle steps compose. Runs from the app module (Gradle's working directory for unit tests).
 */
class MainActivityTestsGoOfflineTest {
    private val names = Regex("""MainActivity::class|<\s*MainActivity\s*>""")
    private val launches = Regex("""\b(buildActivity|setupActivity|launchActivity)\b|\bActivityScenario\b|\bcreateAndroidComposeRule\b""")
    private val registered = Regex("""(@get:Rule|@JvmField\s+@Rule)\s+val\s+\w+\s*=\s*SignInOfflineRule\(\)""")

    private fun code(text: String) = text.lines()
        .filterNot { it.trimStart().let { l -> l.startsWith("//") || l.startsWith("/*") || l.startsWith("*") } }.joinToString("\n")
    private fun needsRule(text: String) =
        (names.containsMatchIn(text) && launches.containsMatchIn(text)) || text.contains("NativeSignInScreen(") || text.contains("BoardApp(")

    @Test fun theMatchesCoverEveryWayOfStartingTheApp() {
        for (t in listOf("Robolectric.buildActivity(MainActivity::class.java).setup()", "launchActivity<MainActivity>()",
            "ActivityScenario.launch(MainActivity::class.java)", "createAndroidComposeRule<MainActivity>()",
            "rule.setContent { NativeSignInScreen(origin = o) }", "rule.setContent { BoardApp() }")) assertTrue(t, needsRule(t))
        assertFalse("an intent alone is not a start", needsRule("Intent(ctx, MainActivity::class.java)"))
        assertFalse("a commented rule is not registered", registered.containsMatchIn(code("    // @get:Rule val x = SignInOfflineRule()")))
        assertFalse("a rule in a KDoc is not registered", registered.containsMatchIn(code("     * @get:Rule val x = SignInOfflineRule()")))
        assertTrue("a registered rule is", registered.containsMatchIn(code("    @get:Rule val offline = SignInOfflineRule()")))
        assertTrue("so is a @JvmField one", registered.containsMatchIn(code("    @JvmField @Rule val offline = SignInOfflineRule()")))
        assertFalse("a bare @Rule on a property never runs", registered.containsMatchIn(code("    @Rule val offline = SignInOfflineRule()")))
    }

    @Test fun everyTestThatStartsTheAppRegistersTheRule() {
        val root = File("src/test")
        assertTrue("run from the app module: ${root.absolutePath}", root.isDirectory)
        val starting = root.walkTopDown().filter { it.isFile && (it.extension == "kt" || it.extension == "java") && it.name != "MainActivityTestsGoOfflineTest.kt" }
            .filter { needsRule(code(it.readText())) }.toList()
        assertTrue("finds both known files, so the match still works: ${starting.map { it.name }}",
            starting.map { it.name }.containsAll(listOf("MainActivityLeavesNoWorkTest.kt", "OldHandoffNonceTest.kt")))
        assertEquals("start MainActivity or draw NativeSignInScreen or BoardApp without registering SignInOfflineRule", emptyList<String>(),
            starting.filterNot { registered.containsMatchIn(code(it.readText())) }.map { it.name })
    }
}
