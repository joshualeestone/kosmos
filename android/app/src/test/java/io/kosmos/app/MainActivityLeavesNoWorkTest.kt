package io.kosmos.app

import android.content.res.Configuration
import android.os.Looper
import androidx.compose.material3.Text
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.kosmos.app.signin.SignInNetwork
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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
 * same JVM still go idle. Before, the email step's review-door request (real network) could still be running when such a
 * test ended; when it came back just as Robolectric reset the main looper, Compose's main dispatcher was left waiting on
 * a dropped message, and 13 later Compose tests failed with AppNotIdleException.
 *
 * The method names fix the order (NAME_ASCENDING): b_ checks the Compose test that runs right after a_, so keep the a_ and
 * b_ prefixes if either is renamed.
 */
@RunWith(RobolectricTestRunner::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class MainActivityLeavesNoWorkTest {
    @get:Rule val offline = SignInOfflineRule()
    @get:Rule val rule = createComposeRule()

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    /** Threads running sign-in code, which nothing may do while the rule is on. */
    private fun signInWork(): List<String> = Thread.getAllStackTraces()
        .mapNotNull { (t, st) -> st.firstOrNull { it.className.startsWith("io.kosmos.app.signin") }?.let { t.name + " in " + it } }

    /** The guard: fails whenever the review door is asked, whatever the network does, and if the email step (where it
     *  is asked) was never reached, so a different first screen cannot make it pass for nothing. */
    @Test @Config(qualifiers = "notnight") fun a_theAppResumedSwitchedAndClosedAsksNoReviewDoor() {
        val asksBefore = SignInNetwork.reviewDoorAsks.get()
        val skipsBefore = SignInNetwork.reviewDoorSkips.get()
        val screen = Robolectric.buildActivity(MainActivity::class.java).setup()
        idle()
        val c = Configuration(screen.get().resources.configuration).apply {
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or Configuration.UI_MODE_NIGHT_YES
        }
        screen.configurationChange(c)
        idle()
        screen.pause().stop().destroy()
        idle()
        assertEquals("review-door asks", asksBefore, SignInNetwork.reviewDoorAsks.get())
        assertTrue("the email step was reached", SignInNetwork.reviewDoorSkips.get() > skipsBefore)
        assertEquals("sign-in code still running", emptyList<String>(), signInWork())
    }

    /** The card's symptom. It failed only some of the time before the fix (network timing), so a pass here proves
     *  little alone; a_ is the check that fails every time. */
    @Test fun b_aComposeScreenAfterwardsGoesIdle() {
        rule.setContent { Text("after the app") }
        rule.onNodeWithText("after the app").assertIsDisplayed()
    }
}
