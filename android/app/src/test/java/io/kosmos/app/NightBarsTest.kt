package io.kosmos.app

import android.app.Activity
import android.content.res.Configuration
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * kosmos#11678: a light/dark switch is handled in place, so the bars the theme set when the window was made are set
 * again from the new mode. Measured on an emulator before this: without it the status bar kept the old mode's icons
 * (dark on a dark bar, white on a light one).
 */
@RunWith(RobolectricTestRunner::class)
class NightBarsTest {
    @get:Rule val offline = SignInOfflineRule()   // kosmos#11726: MainActivityTestsGoOfflineTest asks every file that starts MainActivity for it
    private fun mode(base: Configuration, night: Boolean) = Configuration(base).apply {
        uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or
            (if (night) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
    }

    private fun lightIcons(a: Activity) = WindowCompat.getInsetsController(a.window, a.window.decorView)
        .let { it.isAppearanceLightStatusBars to it.isAppearanceLightNavigationBars }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    @Test fun theIconsFollowTheNewModeEachWay() {
        val a = Robolectric.buildActivity(Activity::class.java).setup().get()
        val base = a.resources.configuration
        NightBars.follow(a, mode(base, night = true))
        assertEquals("dark: light icons on both bars", false to false, lightIcons(a))
        NightBars.follow(a, mode(base, night = false))
        assertEquals("light: dark icons on both bars", true to true, lightIcons(a))
    }

    @Test fun nightIsReadFromTheModeBitsAlone() {
        val base = Configuration().apply { uiMode = Configuration.UI_MODE_TYPE_NORMAL }
        assertTrue(NightBars.isNight(mode(base, night = true)))
        assertFalse(NightBars.isNight(mode(base, night = false)))
        assertFalse("undefined is not night", NightBars.isNight(base))
    }

    /**
     * The colours follow paints below Android 15 resolve from the mode the activity is in now. This checks the
     * resources only: a colour set on the window is not observable under Robolectric at API 36 (it reads back 0), so
     * the paint itself was checked on an Android 14 emulator (the plan's weakest part).
     */
    @Test @Config(qualifiers = "night") fun theBarColourResourceIsTheDarkOneInDarkMode() {
        val a = Robolectric.buildActivity(Activity::class.java).setup().get()
        assertEquals(0xff0c0d0f.toInt(), ContextCompat.getColor(a, R.color.status_bar_color))
        assertEquals(0xff0c0d0f.toInt(), ContextCompat.getColor(a, R.color.navigation_bar_color))
    }

    @Test @Config(qualifiers = "notnight") fun theBarColourResourceIsTheLightOneInLightMode() {
        val a = Robolectric.buildActivity(Activity::class.java).setup().get()
        assertEquals(0xfffaf9f7.toInt(), ContextCompat.getColor(a, R.color.status_bar_color))
        assertEquals(0xfffaf9f7.toInt(), ContextCompat.getColor(a, R.color.navigation_bar_color))
    }

    /**
     * The wiring, through the real manifest: the app's own screen takes a switch to dark in place (the same activity,
     * not a new one) and its bars change with it. Fails if uiMode leaves the manifest (a new activity) or if
     * MainActivity stops calling NightBars (the icons stay dark).
     */
    @Test @Config(qualifiers = "notnight") fun theAppTakesASwitchInPlaceAndItsBarsFollow() {
        // Created only, as OldHandoffNonceTest: a resumed MainActivity left work that kept later Compose tests in the
        // same run from going idle (13 of them, seen on this branch's full suite).
        val screen = Robolectric.buildActivity(MainActivity::class.java).create()
        idle()
        val before = screen.get()
        assertEquals("light at the start", true to true, lightIcons(before))
        screen.configurationChange(mode(before.resources.configuration, night = true))
        idle()
        assertSame("the same activity, not a new one", before, screen.get())
        assertEquals("dark now: light icons", false to false, lightIcons(screen.get()))
        screen.destroy()
        idle()
    }
}
