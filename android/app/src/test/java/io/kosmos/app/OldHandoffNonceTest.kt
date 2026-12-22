package io.kosmos.app

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/** kosmos#11310: what the old "Open my Kosmos" hand-off left behind on a phone, and that nothing answers its link. */
@RunWith(RobolectricTestRunner::class)
class OldHandoffNonceTest {
    @get:Rule val offline = SignInOfflineRule()   // kosmos#11726: MainActivityTestsGoOfflineTest asks every file that starts MainActivity for it
    private val app = ApplicationProvider.getApplicationContext<Application>()
    private val prefs = app.getSharedPreferences("kosmos", Context.MODE_PRIVATE)   // the old app's file, spelled out

    private fun saveAnOldCode() =
        prefs.edit().putString("handoffNonce", "0123456789abcdef0123456789abcdef").putString("other", "kept").commit()

    @Test fun forgetDropsTheOldCodeAndNothingElse() {
        OldHandoffNonce.forget(app)
        assertTrue("with nothing saved it writes nothing", prefs.all.isEmpty())
        saveAnOldCode()
        OldHandoffNonce.forget(app)
        assertEquals(mapOf("other" to "kept"), prefs.all)
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    /**
     * The wiring: the app's own start calls it. The first [idle] lets the start's posted work finish: left pending, later
     * Compose screen tests in the same process never went idle and timed out (#11343's CI).
     */
    @Test fun startingTheAppDropsTheOldCode() {
        saveAnOldCode()
        val screen = Robolectric.buildActivity(MainActivity::class.java).create()
        idle()
        screen.destroy()
        idle()
        assertFalse(prefs.contains("handoffNonce"))
    }

    @Test fun nothingInTheAppAnswersTheOldLink() {
        fun answers(i: Intent) = app.packageManager.queryIntentActivities(i.setPackage(app.packageName), 0)
        assertTrue(answers(Intent(Intent.ACTION_VIEW, Uri.parse("kosmos-open://open"))).isEmpty())
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        assertTrue("the control: the app's launcher is found this way", answers(launcher).isNotEmpty())
    }
}
