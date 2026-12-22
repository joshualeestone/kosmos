package io.kosmos.app

import android.content.res.Configuration
import android.os.Looper
import androidx.compose.material3.Text
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.kosmos.app.signin.SignInNetwork
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.FixMethodOrder
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * kosmos#11726: a test may resume MainActivity, switch it to dark and close it, and the Compose tests after it in the
 * same JVM still go idle. Before, the email step's review-door request (real network) was still running when such a
 * test ended; when it came back just as Robolectric reset the main looper, Compose's main dispatcher was left waiting
 * on a dropped message, and 13 later Compose tests failed with AppNotIdleException (intermittently, by network timing).
 * Fails if the switch stops being read (the request is in flight at the end of the first test).
 */
@RunWith(RobolectricTestRunner::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class MainActivityLeavesNoWorkTest {
    @get:Rule val rule = createComposeRule()

    @Before fun offline() { SignInNetwork.offForTests = true }
    @After fun online() { SignInNetwork.offForTests = false }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    /** App code still running on any thread but this one: none may outlive the activity. */
    private fun appWorkRunning(): List<String> = Thread.getAllStackTraces().filterKeys { it !== Thread.currentThread() }
        .mapNotNull { (t, st) -> st.firstOrNull { it.className.startsWith("io.kosmos.app") }?.let { t.name + " in " + it } }

    @Test @Config(qualifiers = "notnight") fun a_theAppResumedSwitchedAndClosedLeavesNothingRunning() {
        val screen = Robolectric.buildActivity(MainActivity::class.java).setup()
        idle()
        val c = Configuration(screen.get().resources.configuration).apply {
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or Configuration.UI_MODE_NIGHT_YES
        }
        screen.configurationChange(c)
        idle()
        screen.pause().stop().destroy()
        idle()
        assertEquals("nothing of the app's still running", emptyList<String>(), appWorkRunning())
    }

    @Test fun b_aComposeScreenAfterwardsGoesIdle() {
        rule.setContent { Text("after the app") }
        rule.onNodeWithText("after the app").assertIsDisplayed()
    }
}
