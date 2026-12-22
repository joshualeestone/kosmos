package io.kosmos.app

import android.app.Activity
import android.content.res.Configuration
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat

/**
 * kosmos#11678: the system bars for the phone's light or dark setting, set again when it changes in place. The theme
 * (values and values-night styles) sets them only when the window is made, and a light/dark switch no longer makes it
 * again (the manifest), so without this the bars keep the old mode's icons, and below Android 15 its colours too.
 * NightBarsTest.
 */
object NightBars {
    fun isNight(config: Configuration): Boolean =
        (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    /**
     * Dark icons on a light bar, light icons on a dark one, as windowLightStatusBar and windowLightNavigationBar say.
     * [config] is the activity's own, as onConfigurationChanged hands it over: the colours below are read from the
     * activity's resources, which already follow it there.
     */
    fun follow(activity: Activity, config: Configuration) {
        val window = activity.window
        val light = !isNight(config)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
        // From Android 15 the app draws behind the bars and their colour is not used.
        if (Build.VERSION.SDK_INT < 35) {
            @Suppress("DEPRECATION")
            window.statusBarColor = ContextCompat.getColor(activity, R.color.status_bar_color)
            @Suppress("DEPRECATION")
            window.navigationBarColor = ContextCompat.getColor(activity, R.color.navigation_bar_color)
        }
    }
}
