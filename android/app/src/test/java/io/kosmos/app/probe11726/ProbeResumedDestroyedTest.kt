package io.kosmos.app.probe11726

import androidx.compose.material3.Text
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.kosmos.app.MainActivity
import org.junit.FixMethodOrder
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner

/** kosmos#11726 measurement only (not for merge): a resumed MainActivity, then a plain Compose check in the same JVM. */
@RunWith(RobolectricTestRunner::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class ProbeResumedDestroyedTest {
    @get:Rule val rule = createComposeRule()

    @Test fun a_resumeTheApp() {
        val screen = Robolectric.buildActivity(MainActivity::class.java).setup()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(2))
        screen.destroy()
    }

    @Test fun b_aComposeScreenAfterwardsGoesIdle() {
        rule.setContent { Text("probe hello") }
        rule.onNodeWithText("probe hello").assertIsDisplayed()
    }
}
